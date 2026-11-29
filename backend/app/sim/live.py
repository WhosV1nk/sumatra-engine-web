"""Live simulation: owns a SensorSimulator, runs the intelligence pipeline, streams updates.

Per tick (PRD §7 / §17 evidence chain):
    simulator -> signal validation -> history -> anomaly detection
after each batch:
    health assessment -> WebSocket events

All mutation happens on the asyncio event-loop thread (control endpoints are
`async def`), so no locking is needed.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections import deque
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

from ..intel.anomaly import AnomalyDetector
from ..intel.health import assess
from ..intel.validation import Quality, validate_sample
from ..registry import Registry
from ..schemas import (
    Anomaly,
    DataSource,
    FaultEvent,
    SensorHistory,
    SensorReading,
    SensorSample,
    SensorState,
    SensorStatus,
    SensorValue,
    SimStatus,
    SimulationInfo,
    VehicleHealth,
)
from .engine import FAULTS, SIM_VERSION, SensorSimulator, SimConfig

log = logging.getLogger(__name__)

HISTORY_SECONDS = 600  # retained per sensor
WALL_TICK = 0.1  # s between loop iterations
MAX_BATCH = 400  # cap ticks per iteration (speed 20 => 20 ticks)


class LiveSimulation:
    def __init__(self, registry: Registry, config: SimConfig | None = None):
        self.registry = registry
        self.vehicle_id = registry.vehicle.vehicle_id
        self.simulation_id = f"live-{self.vehicle_id}"
        self.sim = SensorSimulator(config)
        self.status = SimStatus.idle
        self.speed = 1.0
        self.sim_epoch: datetime | None = None
        maxlen = int(HISTORY_SECONDS / self.sim.config.dt)
        # history and latest hold *valid* samples only; quality tracks the rest
        self.history: dict[str, deque[tuple[float, SensorValue]]] = {
            sid: deque(maxlen=maxlen) for sid in registry.sensors
        }
        self.latest: dict[str, tuple[float, SensorValue]] = {}
        self.quality: dict[str, Quality] = {}
        self.detector = AnomalyDetector(registry.sensors, registry.validation, registry.rules)
        self.fault_log: list[FaultEvent] = []
        self.health: VehicleHealth = self._assess()
        self.subscribers: set[asyncio.Queue] = set()
        self._acc = 0.0
        self._task: asyncio.Task | None = None
        self._health_sig = self._signature(self.health)
        self._status_sig = self.statuses()

    # --- info ----------------------------------------------------------------

    @property
    def config(self) -> SimConfig:
        return self.sim.config

    @property
    def mode(self) -> str:
        return "anomaly" if self.sim.faults else "normal"

    def info(self) -> SimulationInfo:
        return SimulationInfo(
            simulation_id=self.simulation_id,
            vehicle_id=self.vehicle_id,
            scenario_id=self.config.scenario_id,
            mode=self.mode,
            status=self.status,
            speed=self.speed,
            seed=self.config.seed,
            dt=self.config.dt,
            sim_time=self.sim.t,
            sim_epoch=self.sim_epoch,
            simulation_version=SIM_VERSION,
            source=DataSource.simulation,
            active_faults=sorted(self.sim.faults),
            fault_log=list(self.fault_log),
        )

    def sensor_status(self, sensor_id: str) -> SensorStatus:
        q = self.quality.get(sensor_id)
        if q is None or q == Quality.missing:
            return SensorStatus.offline
        if q == Quality.invalid:
            return SensorStatus.invalid
        if sensor_id in self.detector.degraded_sensors():
            return SensorStatus.degraded
        return SensorStatus.simulated

    def statuses(self) -> dict[str, SensorStatus]:
        return {sid: self.sensor_status(sid) for sid in self.registry.sensors}

    def _timestamp(self, t: float) -> datetime:
        return (self.sim_epoch or datetime.now(UTC)) + timedelta(seconds=t)

    def reading(self, sensor_id: str) -> SensorReading | None:
        if sensor_id not in self.latest:
            return None
        t, value = self.latest[sensor_id]
        return SensorReading(
            sensor_id=sensor_id,
            timestamp=self._timestamp(t),
            t=t,
            value=value,
            unit=self.registry.sensors[sensor_id].unit,
            quality=self.quality.get(sensor_id, Quality.missing).value,
            source=DataSource.simulation,
        )

    def sensor_state(self) -> SensorState:
        readings = [r for sid in self.registry.sensors if (r := self.reading(sid))]
        return SensorState(
            vehicle_id=self.vehicle_id,
            simulation_id=self.simulation_id,
            sim_time=self.sim.t,
            statuses=self.statuses(),
            readings=readings,
        )

    def sensor_history(self, sensor_id: str, window_s: float, max_points: int) -> SensorHistory:
        buf = self.history[sensor_id]
        cutoff = self.sim.t - window_s
        pts = [p for p in buf if p[0] >= cutoff]
        downsampled = len(pts) > max_points
        if downsampled:
            stride = -(-len(pts) // max_points)  # ceil
            pts = pts[::stride]
        return SensorHistory(
            sensor_id=sensor_id,
            unit=self.registry.sensors[sensor_id].unit,
            simulation_id=self.simulation_id,
            sim_epoch=self.sim_epoch,
            downsampled=downsampled,
            samples=[SensorSample(t=t, value=v) for t, v in pts],
        )

    def anomalies(self, status: str | None = None) -> list[Anomaly]:
        items = sorted(self.detector.anomalies.values(), key=lambda a: a.t, reverse=True)
        return [a for a in items if status is None or a.status == status]

    # --- control -------------------------------------------------------------

    def start(self) -> None:
        if self.sim_epoch is None:
            self.sim_epoch = datetime.now(UTC)
        self.status = SimStatus.running
        self._publish_status()

    def pause(self) -> None:
        if self.status == SimStatus.running:
            self.status = SimStatus.paused
            self._publish_status()

    def reset(self) -> None:
        """Back to t=0 with the same seed; clears simulation data only (PRD §15.2)."""
        self.sim.reset()
        self.status = SimStatus.idle
        self.sim_epoch = None
        self._acc = 0.0
        self.latest.clear()
        self.quality.clear()
        self.fault_log.clear()
        self.detector.reset()
        for buf in self.history.values():
            buf.clear()
        self._after_batch([], force=True)
        self._publish_status()

    def set_speed(self, speed: float) -> None:
        self.speed = speed
        self._publish_status()

    def set_seed(self, seed: int) -> None:
        """Only allowed at t=0 so a run always maps to exactly one seed."""
        if self.sim.t > 0:
            raise ValueError("reset the simulation before changing the seed")
        self.sim = SensorSimulator(replace(self.config, seed=seed))
        self._publish_status()

    def inject_fault(self, fault_id: str) -> None:
        if fault_id not in FAULTS:
            raise KeyError(fault_id)
        if fault_id in self.sim.faults:
            return
        self.sim.inject(fault_id)
        self.fault_log.append(FaultEvent(fault_id=fault_id, action="inject", t=self.sim.t))
        self._publish_status()

    def clear_fault(self, fault_id: str) -> None:
        if fault_id not in FAULTS:
            raise KeyError(fault_id)
        if fault_id not in self.sim.faults:
            return
        self.sim.clear(fault_id)
        self.fault_log.append(FaultEvent(fault_id=fault_id, action="clear", t=self.sim.t))
        self._publish_status()

    def dismiss_anomaly(self, anomaly_id: str) -> Anomaly:
        a = self.detector.dismiss(anomaly_id)
        self._after_batch([a])
        return a

    # --- stepping ------------------------------------------------------------

    def advance(self, ticks: int) -> list[dict[str, Any]]:
        """Run `ticks` steps through the full pipeline; return streamed samples."""
        samples: list[dict[str, Any]] = []
        changed: list[Anomaly] = []
        faults_before = set(self.sim.faults)
        sensor_ids = self.registry.sensors.keys()
        for _ in range(ticks):
            values = self.sim.step()
            t = self.sim.t
            quality = validate_sample(values, self.registry.validation, sensor_ids)
            self.quality = quality
            valid = {}
            for sid, q in quality.items():
                if q == Quality.valid:
                    v = values[sid]
                    self.history[sid].append((t, v))
                    self.latest[sid] = (t, v)
                    valid[sid] = v
            changed.extend(self.detector.update(t, values, quality))
            samples.append({"t": t, "values": valid})
        if ticks:
            if set(self.sim.faults) != faults_before:  # one-shot fault expired
                self.fault_log.extend(
                    FaultEvent(fault_id=f, action="expired", t=self.sim.t)
                    for f in faults_before - set(self.sim.faults)
                )
                self._publish_status()
            self._publish(
                "sensor_update",
                {"simulation_id": self.simulation_id, "sim_time": self.sim.t, "samples": samples},
            )
            self._after_batch(changed)
        return samples

    def _assess(self) -> VehicleHealth:
        return assess(
            self.registry,
            self.detector.open,
            self.quality,
            self.registry.rules["severity_penalty"],
            datetime.now(UTC),
        )

    @staticmethod
    def _signature(h: VehicleHealth) -> tuple:
        return tuple(
            (c.component_id, c.health_value, c.confidence, tuple(c.anomaly_ids)) for c in h.components
        )

    def _after_batch(self, changed: list[Anomaly], force: bool = False) -> None:
        latest_by_id = {a.anomaly_id: a for a in changed}
        for a in latest_by_id.values():
            self._publish("anomaly_update", {"anomaly": a.model_dump(mode="json")})
        self.health = self._assess()
        sig = self._signature(self.health)
        if force or sig != self._health_sig:
            self._health_sig = sig
            self._publish("health_update", {"health": self.health.model_dump(mode="json")})
        statuses = self.statuses()
        if force or statuses != self._status_sig:
            self._status_sig = statuses
            self._publish("sensor_status", {"statuses": {k: v.value for k, v in statuses.items()}})

    async def run_forever(self) -> None:
        while True:
            await asyncio.sleep(WALL_TICK)
            if self.status != SimStatus.running:
                continue
            self._acc += WALL_TICK * self.speed
            ticks = min(MAX_BATCH, int(self._acc / self.config.dt + 1e-9))
            if ticks <= 0:
                continue
            self._acc -= ticks * self.config.dt
            try:
                self.advance(ticks)
            except Exception:  # keep the loop alive; surface in logs
                log.exception("simulation step failed")
                self.status = SimStatus.paused
                self._publish_status()

    def start_loop(self) -> None:
        if self._task is None:
            self._task = asyncio.get_running_loop().create_task(self.run_forever())

    async def stop_loop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    # --- streaming -----------------------------------------------------------

    def envelope(self, event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
        """PRD §12.8 WebSocket event envelope."""
        return {
            "event_type": event_type,
            "timestamp": datetime.now(UTC).isoformat(),
            "vehicle_id": self.vehicle_id,
            "payload": payload,
        }

    def snapshot(self) -> dict[str, Any]:
        return self.envelope(
            "snapshot",
            {
                "simulation": self.info().model_dump(mode="json"),
                "sensor_state": self.sensor_state().model_dump(mode="json"),
                "health": self.health.model_dump(mode="json"),
                "anomalies": [a.model_dump(mode="json") for a in self.anomalies()],
            },
        )

    def _publish_status(self) -> None:
        self._publish(
            "simulation_status",
            {
                "simulation": self.info().model_dump(mode="json"),
                "statuses": {k: v.value for k, v in self.statuses().items()},
            },
        )

    def _publish(self, event_type: str, payload: dict[str, Any]) -> None:
        if not self.subscribers:
            return
        msg = self.envelope(event_type, payload)
        for q in list(self.subscribers):
            try:
                q.put_nowait(msg)
            except asyncio.QueueFull:
                # Slow client: drop its backlog and make it resync from a snapshot.
                log.warning("websocket subscriber lagging; resyncing")
                while not q.empty():
                    q.get_nowait()
                q.put_nowait(self.snapshot())
