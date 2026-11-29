"""Crash simulation state machine and orchestration (PRD §5.7).

    idle -> configuring -> ready -> running -> event_detected -> post_event -> replay -> completed

`create` validates the scenario (configuring -> ready). `start` generates the
scenario deterministically, then plays the states back over wall time
(`playback` wall seconds per scenario second; 0 = instant, used by tests) so
operators can follow the run. At the end the incident and its replay dataset
are stored, and the live vehicle enters its post-event state.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime

from ..registry import Registry
from ..schemas import (
    CrashCreate,
    CrashSimulationInfo,
    CrashState,
    Incident,
    IncidentStatus,
    Pose,
    ReplayData,
)
from ..sim.engine import SIM_VERSION
from ..store import IncidentStore
from . import assess
from .events import NoEventDetected, detect, metrics, timeline
from .generator import generate
from .model import crash_model

log = logging.getLogger(__name__)


class CrashConflict(Exception):
    pass


class CrashRunner:
    def __init__(self, registry: Registry, live, store: IncidentStore, playback: float = 0.4):
        self.registry = registry
        self.live = live
        self.store = store
        self.playback = playback
        self.sims: dict[str, CrashSimulationInfo] = {}
        self._seq = 0
        self._tasks: set[asyncio.Task] = set()

    @property
    def version(self) -> str:
        return f"{SIM_VERSION}/{crash_model()['model_version']}"

    def latest(self) -> CrashSimulationInfo | None:
        return next(reversed(self.sims.values()), None) if self.sims else None

    def create(self, req: CrashCreate) -> CrashSimulationInfo:
        self._seq += 1
        cfg = req.model_dump(exclude={"scenario_id"})
        info = CrashSimulationInfo(
            simulation_id=f"crash-{self._seq:04d}",
            vehicle_id=self.registry.vehicle.vehicle_id,
            scenario_id=req.scenario_id or f"{req.scenario_type.value}_v1",
            state=CrashState.configuring,
            progress=0.0,
            config=cfg,
            created_at=datetime.now(UTC),
            simulation_version=self.version,
        )
        self.sims[info.simulation_id] = info
        info.state = CrashState.ready  # validation already done by CrashCreate
        self._publish(info)
        return info

    def get(self, sim_id: str) -> CrashSimulationInfo:
        return self.sims[sim_id]

    def reset(self, sim_id: str) -> CrashSimulationInfo:
        info = self.sims[sim_id]
        if info.state in (CrashState.running, CrashState.event_detected, CrashState.post_event, CrashState.replay):
            raise CrashConflict("crash scenarios run to completion; wait for it to finish")
        info.state, info.progress, info.incident_id, info.error = CrashState.ready, 0.0, None, None
        self._publish(info)
        return info

    def start(self, sim_id: str) -> CrashSimulationInfo:
        info = self.sims[sim_id]
        if info.state != CrashState.ready:
            raise CrashConflict(f"simulation is {info.state.value}; reset it to run again")
        if self.live.collision_sim is not None:
            raise CrashConflict("another crash simulation is running")
        if self.live.incident_id is not None:
            raise CrashConflict("vehicle is in a post-event state; reset the live simulation first")
        info.state, info.progress = CrashState.running, 0.0
        self.live.enter_collision(sim_id)
        self._publish(info)
        if self.playback <= 0:
            self._execute(info)
        else:
            task = asyncio.get_running_loop().create_task(self._run_async(info))
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)
        return info

    # --- execution -------------------------------------------------------------------

    def _compute(self, info: CrashSimulationInfo):
        run = generate(info.config)
        det = detect(run)
        return run, det

    def _execute(self, info: CrashSimulationInfo) -> None:
        """Instant path: compute and walk every state without waiting."""
        try:
            run, det = self._compute(info)
            for state in (CrashState.event_detected, CrashState.post_event, CrashState.replay):
                info.state = state
                self._publish(info)
            self._finish(info, run, det)
        except Exception as e:  # noqa: BLE001 - surface any failure as the failed state
            self._fail(info, e)

    async def _run_async(self, info: CrashSimulationInfo) -> None:
        try:
            run, det = self._compute(info)
            total = run.t[-1]
            zero = det.zero_t
            rest = run.t[det.rest_idx] if det.rest_idx is not None else zero + 1.0
            step = 0.25

            async def play(until: float, start: float) -> None:
                t = start
                while t < until:
                    await asyncio.sleep(step)
                    t = min(until, t + step / self.playback)
                    info.progress = round(t / total, 3)
                    self._publish(info)

            await play(zero, 0.0)
            info.state = CrashState.event_detected
            self._publish(info)
            await asyncio.sleep(0.8)  # hold so the event is visible
            info.state = CrashState.post_event
            await play(min(total, rest + 0.5), zero)
            await play(total, min(total, rest + 0.5))
            info.state = CrashState.replay
            self._publish(info)
            await asyncio.sleep(0.3)
            self._finish(info, run, det)
        except Exception as e:
            log.exception("crash simulation failed")
            self._fail(info, e)

    def _fail(self, info: CrashSimulationInfo, e: Exception) -> None:
        info.state = CrashState.failed
        info.error = str(e) if isinstance(e, NoEventDetected) else f"{type(e).__name__}: {e}"
        self.live.exit_collision()
        self._publish(info)

    def _finish(self, info, run, det) -> None:
        seq, incident_id = self.store.next_id()
        cfg = info.config
        mt = metrics(run, det)
        tl = timeline(run, det, incident_id)
        dmg = assess.damage(cfg, det, self.registry.components)
        occ = assess.occupants(cfg, det, incident_id)
        severity = assess.incident_severity(cfg, det)
        damaged = [d for d in dmg if d.category != "none"]
        high_risk = sum(o.assessment == "potentially_high_risk_event" for o in occ)
        occupied = sum(o.occupancy == "occupied" for o in occ)
        label = cfg.scenario_type.value.replace("_", " ")
        dynamics = (
            f"roll {mt.max_roll_deg:.0f}°"
            if cfg.scenario_type.value == "rollover"
            else f"Δv {mt.delta_v_kmh:.1f} km/h, peak {mt.peak_accel_g:.1f} g over {mt.pulse_duration_ms} ms"
        )
        summary = (
            f"Simulated {label} at {mt.speed_at_impact_kmh:.0f} km/h ({dynamics}). "
            f"{len(damaged)} components with estimated damage "
            f"({sum(d.category == 'severe' for d in damaged)} severe). "
            f"{occupied} occupied seat(s); {high_risk} with potentially high-risk crash dynamics."
        )
        incident = Incident(
            incident_id=incident_id,
            vehicle_id=info.vehicle_id,
            timestamp=datetime.now(UTC),
            type="simulated_collision",
            classification=cfg.scenario_type.value,
            severity=severity,
            status=IncidentStatus.new,
            source="simulation",
            simulation_id=info.simulation_id,
            simulation_version=self.version,
            scenario_id=info.scenario_id,
            scenario=cfg,
            seed=cfg.seed,
            metrics=mt,
            summary=summary,
            uncertainty=assess.DISCLAIMER,
            damage=dmg,
            occupants=occ,
            timeline=tl,
        )
        t0 = det.zero_t
        units = {sid: s.unit for sid, s in self.registry.sensors.items()}
        replay = ReplayData(
            incident_id=incident_id,
            sample_rate_hz=round(1 / run.dt),
            t=[round(t - t0, 3) for t in run.t],
            sensors={sid: [smp.get(sid) for smp in run.samples] for sid in self.registry.sensors},
            units=units,
            poses=[
                Pose(
                    t=round(p.t - t0, 3), x=p.x, y=p.y, heading_deg=p.heading_deg,
                    roll_deg=p.roll_deg, pitch_deg=p.pitch_deg, speed_kmh=p.speed_kmh,
                )
                for p in run.poses
            ],
            markers=tl,
            damage_applied_offset_ms=0,
            damage=dmg,
            occupants=occ,
        )
        self.store.save(seq, incident, replay)
        info.incident_id = incident_id
        info.state, info.progress = CrashState.completed, 1.0
        self.live.enter_post_event(incident)
        self._publish(info)
        self.live._publish("incident_created", {"incident": incident.model_dump(mode="json")})

    def _publish(self, info: CrashSimulationInfo) -> None:
        self.live._publish("crash_status", {"simulation": info.model_dump(mode="json")})
