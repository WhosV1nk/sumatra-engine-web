"""Live normal-mode simulation: owns a SensorSimulator, keeps history, streams updates.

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

from ..registry import Registry
from ..schemas import (
    DataSource,
    SensorHistory,
    SensorReading,
    SensorSample,
    SensorState,
    SensorStatus,
    SensorValue,
    SimStatus,
    SimulationInfo,
)
from .engine import SIM_VERSION, SensorSimulator, SimConfig

log = logging.getLogger(__name__)

HISTORY_SECONDS = 600  # retained per sensor
WALL_TICK = 0.1  # s between loop iterations
MAX_BATCH = 400  # cap ticks per iteration (speed 20 => 20 ticks)


class LiveSimulation:
    mode = "normal"

    def __init__(self, registry: Registry, config: SimConfig | None = None):
        self.registry = registry
        self.vehicle_id = registry.vehicle.vehicle_id
        self.simulation_id = f"live-{self.vehicle_id}"
        self.sim = SensorSimulator(config)
        self.status = SimStatus.idle
        self.speed = 1.0
        self.sim_epoch: datetime | None = None
        maxlen = int(HISTORY_SECONDS / self.sim.config.dt)
        self.history: dict[str, deque[tuple[float, SensorValue]]] = {
            sid: deque(maxlen=maxlen) for sid in registry.sensors
        }
        self.latest: dict[str, tuple[float, SensorValue]] = {}
        self.subscribers: set[asyncio.Queue] = set()
        self._acc = 0.0
        self._task: asyncio.Task | None = None

    # --- info ----------------------------------------------------------------

    @property
    def config(self) -> SimConfig:
        return self.sim.config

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
        )

    def sensor_status(self, sensor_id: str) -> SensorStatus:
        # Offline until the simulator has produced a value for it.
        return SensorStatus.simulated if sensor_id in self.latest else SensorStatus.offline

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
        for buf in self.history.values():
            buf.clear()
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

    # --- stepping ------------------------------------------------------------

    def advance(self, ticks: int) -> list[dict[str, Any]]:
        """Run `ticks` steps, record history, return the samples (for streaming/tests)."""
        out = []
        for _ in range(ticks):
            values = self.sim.step()
            t = self.sim.t
            for sid, v in values.items():
                if sid in self.history:
                    self.history[sid].append((t, v))
                    self.latest[sid] = (t, v)
            out.append({"t": t, "values": values})
        return out

    async def run_forever(self) -> None:
        while True:
            await asyncio.sleep(WALL_TICK)
            if self.status != SimStatus.running:
                continue
            first_samples = not self.latest
            self._acc += WALL_TICK * self.speed
            ticks = min(MAX_BATCH, int(self._acc / self.config.dt + 1e-9))
            if ticks <= 0:
                continue
            self._acc -= ticks * self.config.dt
            samples = self.advance(ticks)
            if first_samples:
                self._publish_status()  # sensors went offline -> simulated
            self._publish(
                "sensor_update",
                {"simulation_id": self.simulation_id, "sim_time": self.sim.t, "samples": samples},
            )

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
