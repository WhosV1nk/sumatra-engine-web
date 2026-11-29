import os
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .registry import Registry, get_registry
from .schemas import (
    Component,
    HealthAssessment,
    Sensor,
    SystemHealth,
    Vehicle,
    VehicleHealth,
    VehicleState,
)

API_VERSION = "1.0.0-sprint1"
SIMULATION_VERSION = "0.0.0"  # no simulation engine yet (Milestone 2)

app = FastAPI(title="SUMATRA API", version=API_VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("SUMATRA_CORS_ORIGINS", "http://localhost:3000").split(","),
    allow_methods=["GET"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api/v1")
Reg = Annotated[Registry, Depends(get_registry)]


def _vehicle(vehicle_id: str, reg: Registry) -> Vehicle:
    if vehicle_id != reg.vehicle.vehicle_id:
        raise HTTPException(404, f"vehicle {vehicle_id} not found")
    return reg.vehicle


def _component(component_id: str, reg: Registry) -> Component:
    try:
        return reg.components[component_id]
    except KeyError:
        raise HTTPException(404, f"component {component_id} not found") from None


@api.get("/health", response_model=SystemHealth)
def system_health() -> SystemHealth:
    return SystemHealth(
        status="ok",
        api_version=API_VERSION,
        simulation_version=SIMULATION_VERSION,
        timestamp=datetime.now(UTC),
    )


@api.get("/vehicles", response_model=list[Vehicle])
def list_vehicles(reg: Reg):
    return [reg.vehicle]


@api.get("/vehicles/{vehicle_id}", response_model=Vehicle)
def get_vehicle(vehicle_id: str, reg: Reg):
    return _vehicle(vehicle_id, reg)


@api.get("/vehicles/{vehicle_id}/state", response_model=VehicleState)
def get_vehicle_state(vehicle_id: str, reg: Reg):
    _vehicle(vehicle_id, reg)
    return reg.vehicle_state()


@api.get("/vehicles/{vehicle_id}/components", response_model=list[Component])
def list_components(vehicle_id: str, reg: Reg):
    _vehicle(vehicle_id, reg)
    return list(reg.components.values())


@api.get("/vehicles/{vehicle_id}/health", response_model=VehicleHealth)
def get_vehicle_health(vehicle_id: str, reg: Reg):
    _vehicle(vehicle_id, reg)
    return reg.vehicle_health()


@api.get("/vehicles/{vehicle_id}/sensors", response_model=list[Sensor])
def list_sensors(vehicle_id: str, reg: Reg):
    _vehicle(vehicle_id, reg)
    return list(reg.sensors.values())


@api.get("/components/{component_id}", response_model=Component)
def get_component(component_id: str, reg: Reg):
    return _component(component_id, reg)


@api.get("/components/{component_id}/health", response_model=HealthAssessment)
def get_component_health(component_id: str, reg: Reg):
    _component(component_id, reg)
    return reg.component_health(component_id)


@api.get("/sensors/{sensor_id}", response_model=Sensor)
def get_sensor(sensor_id: str, reg: Reg):
    try:
        return reg.sensors[sensor_id]
    except KeyError:
        raise HTTPException(404, f"sensor {sensor_id} not found") from None


app.include_router(api)
