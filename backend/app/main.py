import asyncio
import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from functools import lru_cache
from typing import Annotated

from fastapi import (
    APIRouter,
    Depends,
    FastAPI,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware

from .registry import Registry, get_registry
from .schemas import (
    Anomaly,
    AnomalyStatus,
    AnomalyUpdate,
    Component,
    FaultInfo,
    FaultRequest,
    HealthAssessment,
    HealthHistory,
    IndicatorForecast,
    IndicatorTrend,
    MaintenanceSummary,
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
from .sim.live import LiveSimulation

API_VERSION = "1.3.0-m4"


@lru_cache
def get_live() -> LiveSimulation:
    return LiveSimulation(get_registry())


@asynccontextmanager
async def lifespan(_: FastAPI):
    live = get_live()
    live.start_loop()
    yield
    await live.stop_loop()


app = FastAPI(title="SUMATRA API", version=API_VERSION, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("SUMATRA_CORS_ORIGINS", "http://localhost:3000").split(","),
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api/v1")
Reg = Annotated[Registry, Depends(get_registry)]
Live = Annotated[LiveSimulation, Depends(get_live)]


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
        live.health, live.simulation_id, live.status == "running", live.mode, live.statuses()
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


@api.get("/simulations/scenarios", response_model=list[Scenario])
def list_scenarios():
    return [
        Scenario(
            scenario_id="normal_v1",
            mode="normal",
            description="Deterministic normal driving: accelerate, cruise, brake and turn phases.",
        )
    ]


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


@api.get("/simulations/{simulation_id}", response_model=SimulationInfo)
async def get_simulation(simulation_id: str, live: Live):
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


@api.post("/simulations/{simulation_id}/start", response_model=SimulationInfo)
async def start_simulation(simulation_id: str, live: Live):
    sim = _simulation(simulation_id, live)
    sim.start()
    return sim.info()


@api.post("/simulations/{simulation_id}/pause", response_model=SimulationInfo)
async def pause_simulation(simulation_id: str, live: Live):
    sim = _simulation(simulation_id, live)
    sim.pause()
    return sim.info()


@api.post("/simulations/{simulation_id}/reset", response_model=SimulationInfo)
async def reset_simulation(simulation_id: str, live: Live):
    sim = _simulation(simulation_id, live)
    sim.reset()
    return sim.info()


app.include_router(api)


# --- WebSocket (PRD §12.8) ----------------------------------------------------


@app.websocket("/ws/vehicles/{vehicle_id}/state")
async def vehicle_state_ws(ws: WebSocket, vehicle_id: str):
    # TODO(auth): authenticate before accept once roles land (PRD §16).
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
