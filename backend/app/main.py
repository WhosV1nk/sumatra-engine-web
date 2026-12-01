import asyncio
import csv
import io
import json
import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from functools import lru_cache
from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    Depends,
    FastAPI,
    HTTPException,
    Query,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import security
from .crash.runner import CrashConflict, CrashRunner
from .registry import Registry, get_registry
from .schemas import (
    CRASH_DIRECTIONS,
    CRASH_LOCATIONS,
    Anomaly,
    AnomalyStatus,
    AnomalyUpdate,
    Component,
    CrashConfig,
    CrashCreate,
    CrashScenarioType,
    CrashSeverity,
    CrashSimulationInfo,
    DamageAssessment,
    FaultInfo,
    FaultRequest,
    HealthAssessment,
    HealthHistory,
    Incident,
    IncidentEvent,
    IncidentSignals,
    IncidentStatus,
    IncidentSummary,
    IncidentUpdate,
    IndicatorForecast,
    IndicatorTrend,
    MaintenanceSummary,
    OccupantAssessment,
    ReplayData,
    Scenario,
    Sensor,
    SensorHistory,
    SensorState,
    SimulationInfo,
    SimulationUpdate,
    SystemHealth,
    Vehicle,
    VehicleHealth,
    VehicleState,
)
from .sim.engine import FAULTS, SIM_VERSION
from .sim.live import LiveSimulation, PostEventError
from .store import get_store

API_VERSION = "1.5.0-m6"


@lru_cache
def get_live() -> LiveSimulation:
    return LiveSimulation(get_registry())


@lru_cache
def get_crash() -> CrashRunner:
    live = get_live()
    runner = CrashRunner(get_registry(), live, get_store())
    live.crash_runner = runner  # snapshot access
    return runner


@asynccontextmanager
async def lifespan(_: FastAPI):
    live = get_live()
    get_crash()
    live.start_loop()
    yield
    await live.stop_loop()


app = FastAPI(title="SUMATRA API", version=API_VERSION, lifespan=lifespan)


@app.middleware("http")
async def require_proxy_secret(request: Request, call_next):
    """Deployment access control (see app/security.py). Inner to CORS."""
    if not security.request_allowed(request.url.path, request.headers.get(security.SECRET_HEADER)):
        return JSONResponse({"detail": "missing or invalid proxy credentials"}, status_code=401)
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("SUMATRA_CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()],
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    expose_headers=["X-Total-Count"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api/v1")
Reg = Annotated[Registry, Depends(get_registry)]
Live = Annotated[LiveSimulation, Depends(get_live)]
Crash = Annotated[CrashRunner, Depends(get_crash)]


def _vehicle(vehicle_id: str, reg: Registry) -> Vehicle:
    if vehicle_id != reg.vehicle.vehicle_id:
        raise HTTPException(404, f"vehicle {vehicle_id} not found")
    return reg.vehicle


def _component(component_id: str, reg: Registry) -> Component:
    try:
        return reg.components[component_id]
    except KeyError:
        raise HTTPException(404, f"component {component_id} not found") from None


def _sensor(sensor_id: str, reg: Registry, live: LiveSimulation) -> Sensor:
    try:
        s = reg.sensors[sensor_id]
    except KeyError:
        raise HTTPException(404, f"sensor {sensor_id} not found") from None
    return s.model_copy(update={"status": live.sensor_status(sensor_id)})


def _simulation(simulation_id: str, live: LiveSimulation) -> LiveSimulation:
    if simulation_id != live.simulation_id:
        raise HTTPException(404, f"simulation {simulation_id} not found")
    return live


@api.get("/health", response_model=SystemHealth)
def system_health() -> SystemHealth:
    return SystemHealth(
        status="ok",
        api_version=API_VERSION,
        simulation_version=SIM_VERSION,
        timestamp=datetime.now(UTC),
    )


# --- vehicles -----------------------------------------------------------------


@api.get("/vehicles", response_model=list[Vehicle])
def list_vehicles(reg: Reg):
    return [reg.vehicle]


@api.get("/vehicles/{vehicle_id}", response_model=Vehicle)
def get_vehicle(vehicle_id: str, reg: Reg):
    return _vehicle(vehicle_id, reg)


@api.get("/vehicles/{vehicle_id}/state", response_model=VehicleState)
async def get_vehicle_state(vehicle_id: str, reg: Reg, live: Live):
    _vehicle(vehicle_id, reg)
    return reg.vehicle_state(
        live.health,
        live.simulation_id,
        live.status == "running",
        live.mode,
        live.statuses(),
        active_incident_id=live.incident_id,
    )


@api.get("/vehicles/{vehicle_id}/components", response_model=list[Component])
def list_components(vehicle_id: str, reg: Reg):
    _vehicle(vehicle_id, reg)
    return list(reg.components.values())


@api.get("/vehicles/{vehicle_id}/health", response_model=VehicleHealth)
async def get_vehicle_health(vehicle_id: str, reg: Reg, live: Live):
    _vehicle(vehicle_id, reg)
    return live.health


@api.get("/vehicles/{vehicle_id}/sensors", response_model=list[Sensor])
async def list_sensors(vehicle_id: str, reg: Reg, live: Live):
    _vehicle(vehicle_id, reg)
    return [_sensor(sid, reg, live) for sid in reg.sensors]


@api.get("/vehicles/{vehicle_id}/sensor-state", response_model=SensorState)
async def get_sensor_state(vehicle_id: str, reg: Reg, live: Live):
    _vehicle(vehicle_id, reg)
    return live.sensor_state()


# --- components ---------------------------------------------------------------


@api.get("/components/{component_id}", response_model=Component)
def get_component(component_id: str, reg: Reg):
    return _component(component_id, reg)


@api.get("/components/{component_id}/health", response_model=HealthAssessment)
async def get_component_health(component_id: str, reg: Reg, live: Live):
    _component(component_id, reg)
    return next(c for c in live.health.components if c.component_id == component_id)


@api.get("/components/{component_id}/health/history", response_model=HealthHistory)
async def get_component_health_history(
    component_id: str,
    reg: Reg,
    live: Live,
    window_s: Annotated[float, Query(gt=0, le=600)] = 600,
):
    _component(component_id, reg)
    return live.health_history_for(component_id, window_s)


# --- predictive maintenance (PRD §12.5) ---------------------------------------


@api.get("/vehicles/{vehicle_id}/maintenance", response_model=MaintenanceSummary)
async def get_maintenance(vehicle_id: str, reg: Reg, live: Live):
    _vehicle(vehicle_id, reg)
    return live.maintenance()


@api.get("/components/{component_id}/forecast", response_model=list[IndicatorForecast])
async def get_component_forecast(component_id: str, reg: Reg, live: Live):
    _component(component_id, reg)
    return [f for f in live.predictor.forecasts.values() if f.component_id == component_id]


@api.get("/components/{component_id}/trend", response_model=list[IndicatorTrend])
async def get_component_trend(component_id: str, reg: Reg, live: Live):
    _component(component_id, reg)
    return [
        live.predictor.trend(iid)
        for iid, ind in live.predictor.indicators.items()
        if ind.spec["component_id"] == component_id
    ]


# --- anomalies (PRD §12.4) ----------------------------------------------------


@api.get("/vehicles/{vehicle_id}/anomalies", response_model=list[Anomaly])
async def list_anomalies(
    vehicle_id: str, reg: Reg, live: Live, status: AnomalyStatus | None = None
):
    _vehicle(vehicle_id, reg)
    return live.anomalies(status)


def _anomaly(anomaly_id: str, live: LiveSimulation) -> Anomaly:
    try:
        return live.detector.anomalies[anomaly_id]
    except KeyError:
        raise HTTPException(404, f"anomaly {anomaly_id} not found") from None


@api.get("/anomalies/{anomaly_id}", response_model=Anomaly)
async def get_anomaly(anomaly_id: str, live: Live):
    return _anomaly(anomaly_id, live)


@api.patch("/anomalies/{anomaly_id}", response_model=Anomaly)
async def update_anomaly(anomaly_id: str, body: AnomalyUpdate, live: Live):
    a = _anomaly(anomaly_id, live)
    if body.status != AnomalyStatus.dismissed:
        raise HTTPException(422, "only status 'dismissed' can be set; other states follow the data")
    if a.status not in (AnomalyStatus.new, AnomalyStatus.active):
        raise HTTPException(409, f"anomaly is already {a.status}")
    return live.dismiss_anomaly(anomaly_id)


# --- sensors ------------------------------------------------------------------


@api.get("/sensors/{sensor_id}", response_model=Sensor)
async def get_sensor(sensor_id: str, reg: Reg, live: Live):
    return _sensor(sensor_id, reg, live)


@api.get("/sensors/{sensor_id}/history", response_model=SensorHistory)
async def get_sensor_history(
    sensor_id: str,
    reg: Reg,
    live: Live,
    window_s: Annotated[float, Query(gt=0, le=600)] = 60,
    max_points: Annotated[int, Query(ge=10, le=6000)] = 600,
):
    _sensor(sensor_id, reg, live)
    return live.sensor_history(sensor_id, window_s, max_points)


# --- simulations (PRD §12.6) --------------------------------------------------


CRASH_TEXT = {
    CrashScenarioType.front_impact: ("Front impact", "Simulated frontal collision with a haversine deceleration pulse."),
    CrashScenarioType.side_impact: ("Side impact", "Simulated lateral collision from another vehicle."),
    CrashScenarioType.rear_impact: ("Rear impact", "Simulated collision from behind by a faster vehicle."),
    CrashScenarioType.rollover: ("Rollover", "Simulated tripped rollover: 90°, 180° or 360° depending on severity."),
}


@api.get("/simulations/scenarios", response_model=list[Scenario])
def list_scenarios():
    out = [
        Scenario(
            scenario_id="normal_v1",
            mode="normal",
            name="Normal driving",
            description="Deterministic normal driving: accelerate, cruise, brake and turn phases.",
        )
    ]
    for t, (name, desc) in CRASH_TEXT.items():
        defaults = CrashConfig(
            scenario_type=t,
            vehicle_speed_kmh=0 if t == CrashScenarioType.rear_impact else 60 if t != CrashScenarioType.rollover else 80,
        )
        out.append(
            Scenario(
                scenario_id=f"{t.value}_v1",
                mode="collision",
                name=name,
                description=desc,
                scenario_type=t.value,
                directions=list(CRASH_DIRECTIONS[t]),
                locations=list(CRASH_LOCATIONS[t]),
                defaults=defaults.model_dump(mode="json"),
            )
        )
    return out


@api.post("/simulations", response_model=CrashSimulationInfo, status_code=201)
async def create_simulation(body: CrashCreate, crash: Crash):
    return crash.create(body)


@api.get("/simulations/faults", response_model=list[FaultInfo])
def list_faults():
    return [
        FaultInfo(
            fault_id=f.fault_id,
            name=f.name,
            description=f.description,
            component_id=f.component_id,
            sensor_ids=list(f.sensor_ids),
            one_shot=f.one_shot,
        )
        for f in FAULTS.values()
    ]


@api.post("/simulations/{simulation_id}/faults", response_model=SimulationInfo)
async def inject_fault(simulation_id: str, body: FaultRequest, live: Live):
    sim = _simulation(simulation_id, live)
    if body.fault_id not in FAULTS:
        raise HTTPException(404, f"fault {body.fault_id} not found")
    sim.inject_fault(body.fault_id)
    return sim.info()


@api.delete("/simulations/{simulation_id}/faults/{fault_id}", response_model=SimulationInfo)
async def clear_fault(simulation_id: str, fault_id: str, live: Live):
    sim = _simulation(simulation_id, live)
    if fault_id not in FAULTS:
        raise HTTPException(404, f"fault {fault_id} not found")
    sim.clear_fault(fault_id)
    return sim.info()


def _crash_sim(simulation_id: str, crash: CrashRunner) -> CrashSimulationInfo:
    try:
        return crash.get(simulation_id)
    except KeyError:
        raise HTTPException(404, f"simulation {simulation_id} not found") from None


@api.get("/simulations/{simulation_id}", response_model=SimulationInfo | CrashSimulationInfo)
async def get_simulation(simulation_id: str, live: Live, crash: Crash):
    if simulation_id.startswith("crash-"):
        return _crash_sim(simulation_id, crash)
    return _simulation(simulation_id, live).info()


@api.patch("/simulations/{simulation_id}", response_model=SimulationInfo)
async def update_simulation(simulation_id: str, body: SimulationUpdate, live: Live):
    sim = _simulation(simulation_id, live)
    if body.seed is not None and body.seed != sim.config.seed:
        try:
            sim.set_seed(body.seed)
        except ValueError as e:
            raise HTTPException(409, str(e)) from None
    if body.speed is not None:
        sim.set_speed(body.speed)
    return sim.info()


@api.post("/simulations/{simulation_id}/start", response_model=SimulationInfo | CrashSimulationInfo)
async def start_simulation(simulation_id: str, live: Live, crash: Crash):
    if simulation_id.startswith("crash-"):
        _crash_sim(simulation_id, crash)
        try:
            return crash.start(simulation_id)
        except CrashConflict as e:
            raise HTTPException(409, str(e)) from None
    sim = _simulation(simulation_id, live)
    try:
        sim.start()
    except PostEventError as e:
        raise HTTPException(409, str(e)) from None
    return sim.info()


@api.post("/simulations/{simulation_id}/pause", response_model=SimulationInfo)
async def pause_simulation(simulation_id: str, live: Live):
    if simulation_id.startswith("crash-"):
        raise HTTPException(409, "crash scenarios run to completion and cannot be paused")
    sim = _simulation(simulation_id, live)
    sim.pause()
    return sim.info()


@api.post("/simulations/{simulation_id}/reset", response_model=SimulationInfo | CrashSimulationInfo)
async def reset_simulation(simulation_id: str, live: Live, crash: Crash):
    if simulation_id.startswith("crash-"):
        _crash_sim(simulation_id, crash)
        try:
            return crash.reset(simulation_id)
        except CrashConflict as e:
            raise HTTPException(409, str(e)) from None
    if live.collision_sim:
        raise HTTPException(409, "a crash simulation is running; wait for it to finish")
    sim = _simulation(simulation_id, live)
    sim.reset()
    return sim.info()


# --- incidents (PRD §12.7) -----------------------------------------------------


def _incident(incident_id: str) -> Incident:
    inc = get_store().get(incident_id)
    if inc is None:
        raise HTTPException(404, f"incident {incident_id} not found")
    return inc


@api.get("/incidents", response_model=list[IncidentSummary])
def list_incidents(
    response: Response,
    vehicle_id: str | None = None,
    status: IncidentStatus | None = None,
    classification: CrashScenarioType | None = None,
    severity: CrashSeverity | None = None,
    q: Annotated[str | None, Query(max_length=64)] = None,
    sort: Literal["timestamp", "incident_id", "severity", "classification", "status"] = "timestamp",
    order: Literal["asc", "desc"] = "desc",
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    items, total = get_store().list(
        vehicle_id,
        status.value if status else None,
        limit,
        offset,
        q=q,
        classification=classification.value if classification else None,
        severity=severity.value if severity else None,
        sort=sort,
        order=order,
    )
    response.headers["X-Total-Count"] = str(total)
    return items


@api.delete("/incidents/{incident_id}", status_code=204)
async def delete_incident(incident_id: str, live: Live):
    # TODO(auth): restrict to Engineer/Administrator roles once auth lands (PRD §16.2).
    inc = _incident(incident_id)
    if inc.source != "simulation":
        raise HTTPException(403, "only simulated incident records can be deleted")
    if live.incident_id == incident_id:
        raise HTTPException(409, "this incident is the vehicle's active post-event state; reset the vehicle first")
    get_store().delete(incident_id)
    return Response(status_code=204)


@api.get("/incidents/{incident_id}/export")
def export_incident(incident_id: str, format: Literal["json", "csv"] = "json"):
    inc = _incident(incident_id)
    replay = get_store().replay(incident_id)
    if replay is None:
        raise HTTPException(404, "replay data unavailable")
    headers = {"Content-Disposition": f'attachment; filename="{incident_id}.{format}"'}
    if format == "json":
        body = {
            "export_version": 1,
            "exported_at": datetime.now(UTC).isoformat(),
            "disclaimer": inc.uncertainty,
            "incident": inc.model_dump(mode="json"),
            "replay": replay.model_dump(mode="json"),
        }
        return Response(json.dumps(body), media_type="application/json", headers=headers)
    return Response(_replay_csv(replay), media_type="text/csv", headers=headers)


def _replay_csv(replay) -> str:
    """Event-relative samples: pose columns + every numeric sensor (+ GPS lat/lon)."""
    numeric = [
        sid for sid, vals in replay.sensors.items() if any(isinstance(v, (int, float)) and not isinstance(v, bool) for v in vals)
    ]
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(
        ["t_s", "x_m", "y_m", "heading_deg", "roll_deg", "pitch_deg", "speed_kmh"]
        + [f"{sid} [{replay.units[sid]}]" for sid in numeric]
        + ["gps_lat", "gps_lon"]
    )
    gps = replay.sensors.get("sensor.gps", [None] * len(replay.t))
    for i, t in enumerate(replay.t):
        p = replay.poses[i]
        g = gps[i] if isinstance(gps[i], dict) else {}
        w.writerow(
            [t, p.x, p.y, p.heading_deg, p.roll_deg, p.pitch_deg, p.speed_kmh]
            + [replay.sensors[sid][i] for sid in numeric]
            + [g.get("lat", ""), g.get("lon", "")]
        )
    return buf.getvalue()


@api.get("/incidents/{incident_id}", response_model=Incident)
def get_incident(incident_id: str):
    return _incident(incident_id)


@api.patch("/incidents/{incident_id}", response_model=Incident)
def update_incident(incident_id: str, body: IncidentUpdate):
    _incident(incident_id)
    return get_store().update_status(incident_id, body.status)


@api.get("/incidents/{incident_id}/timeline", response_model=list[IncidentEvent])
def get_incident_timeline(incident_id: str):
    return _incident(incident_id).timeline


@api.get("/incidents/{incident_id}/damage", response_model=list[DamageAssessment])
def get_incident_damage(incident_id: str):
    return _incident(incident_id).damage


@api.get("/incidents/{incident_id}/occupants", response_model=list[OccupantAssessment])
def get_incident_occupants(incident_id: str):
    return _incident(incident_id).occupants


@api.get("/incidents/{incident_id}/replay", response_model=ReplayData)
def get_incident_replay(incident_id: str):
    _incident(incident_id)
    replay = get_store().replay(incident_id)
    if replay is None:
        raise HTTPException(404, "replay data unavailable")
    return replay


@api.get("/incidents/{incident_id}/signals", response_model=IncidentSignals)
def get_incident_signals(
    incident_id: str,
    sensor_ids: str | None = None,
    from_ms: int | None = None,
    to_ms: int | None = None,
):
    _incident(incident_id)
    replay = get_store().replay(incident_id)
    if replay is None:
        raise HTTPException(404, "replay data unavailable")
    wanted = sensor_ids.split(",") if sensor_ids else list(replay.sensors)
    unknown = set(wanted) - replay.sensors.keys()
    if unknown:
        raise HTTPException(422, f"unknown sensors {sorted(unknown)}")
    idx = [
        i
        for i, t in enumerate(replay.t)
        if (from_ms is None or t * 1000 >= from_ms) and (to_ms is None or t * 1000 <= to_ms)
    ]
    return IncidentSignals(
        incident_id=incident_id,
        sample_rate_hz=replay.sample_rate_hz,
        t=[replay.t[i] for i in idx],
        sensors={sid: [replay.sensors[sid][i] for i in idx] for sid in wanted},
        units={sid: replay.units[sid] for sid in wanted},
    )


app.include_router(api)


# --- WebSocket (PRD §12.8) ----------------------------------------------------


@app.websocket("/ws/vehicles/{vehicle_id}/state")
async def vehicle_state_ws(ws: WebSocket, vehicle_id: str, token: str | None = None):
    # Deployment access control: signed short-lived token when SUMATRA_PROXY_SECRET is set.
    # TODO(auth): replace with real authentication once roles land (PRD §16).
    if not security.ws_token_valid(token, vehicle_id):
        await ws.close(code=4401)
        return
    live = get_live()
    if vehicle_id != live.vehicle_id:
        await ws.close(code=4404)
        return
    await ws.accept()
    queue: asyncio.Queue = asyncio.Queue(maxsize=200)
    recv: asyncio.Task | None = None
    live.subscribers.add(queue)
    try:
        await ws.send_json(live.snapshot())
        recv = asyncio.create_task(ws.receive_text())  # detects client disconnect
        while True:
            get = asyncio.create_task(queue.get())
            done, _ = await asyncio.wait({get, recv}, return_when=asyncio.FIRST_COMPLETED)
            if get in done:
                await ws.send_json(get.result())
            else:
                get.cancel()
            if recv in done:
                recv.result()  # raises WebSocketDisconnect when the client leaves
                recv = asyncio.create_task(ws.receive_text())  # ignore client chatter
    except WebSocketDisconnect:
        pass
    finally:
        live.subscribers.discard(queue)
        if recv is not None:
            recv.cancel()
