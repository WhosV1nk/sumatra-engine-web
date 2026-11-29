"""API contract (PRD §11). These Pydantic models are the source of truth for the
JSON shapes; the frontend mirrors them in `frontend/src/lib/types.ts`."""

from datetime import datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class DataSource(StrEnum):
    simulation = "simulation"
    hardware = "hardware"  # reserved; excluded from V1


class HealthStatus(StrEnum):
    normal = "normal"
    attention = "attention"
    degraded = "degraded"
    critical = "critical"
    unknown = "unknown"


class SensorStatus(StrEnum):
    active = "active"
    degraded = "degraded"
    offline = "offline"
    invalid = "invalid"
    simulated = "simulated"


class Vehicle(BaseModel):
    vehicle_id: str
    model: str
    configuration_id: str
    state: str
    data_source: DataSource


class Component(BaseModel):
    component_id: str
    vehicle_id: str
    name: str
    category: str
    mapped_3d_node: str
    description: str
    sensor_ids: list[str] = Field(default_factory=list)


class Sensor(BaseModel):
    sensor_id: str
    vehicle_id: str
    name: str
    type: str
    category: str
    unit: str
    sampling_hz: float | None = None
    component_ids: list[str]
    status: SensorStatus
    source: DataSource


class HealthAssessment(BaseModel):
    component_id: str
    timestamp: datetime
    health_value: float = Field(ge=0, le=100)
    status: HealthStatus
    confidence: float | None = Field(default=None, ge=0, le=1)
    method: str
    source: DataSource
    supporting_sensor_ids: list[str] = Field(default_factory=list)


class VehicleHealth(BaseModel):
    vehicle_id: str
    timestamp: datetime
    health_index: float = Field(ge=0, le=100)
    status: HealthStatus
    method: str
    is_prototype: bool = True
    disclaimer: str
    source: DataSource
    components: list[HealthAssessment]


class VehicleState(BaseModel):
    vehicle_id: str
    timestamp: datetime
    status: HealthStatus
    mode: str  # normal | anomaly | collision | post_event | replay
    simulation_id: str
    simulation_active: bool
    source: DataSource
    sensors_total: int
    sensors_available: int


class SystemHealth(BaseModel):
    status: str
    api_version: str
    simulation_version: str
    timestamp: datetime


# --- Milestone 2: sensor simulation -----------------------------------------

SensorValue = float | bool | str | dict[str, Any]


class SimStatus(StrEnum):
    idle = "idle"
    running = "running"
    paused = "paused"


class SensorReading(BaseModel):
    """PRD §11.4, plus `t` (simulation seconds since reset) for charting."""

    sensor_id: str
    timestamp: datetime
    t: float
    value: SensorValue
    unit: str
    quality: str = "valid"
    source: DataSource


class SensorSample(BaseModel):
    t: float
    value: SensorValue


class SensorHistory(BaseModel):
    sensor_id: str
    unit: str
    simulation_id: str
    sim_epoch: datetime | None  # wall time of t=0; timestamp = sim_epoch + t
    downsampled: bool
    samples: list[SensorSample]


class SensorState(BaseModel):
    vehicle_id: str
    simulation_id: str
    sim_time: float
    statuses: dict[str, SensorStatus]
    readings: list[SensorReading]


class Scenario(BaseModel):
    scenario_id: str
    mode: str
    description: str


class SimulationInfo(BaseModel):
    """Reproducibility record (PRD §13.4)."""

    simulation_id: str
    vehicle_id: str
    scenario_id: str
    mode: str
    status: SimStatus
    speed: float
    seed: int
    dt: float
    sim_time: float
    sim_epoch: datetime | None
    simulation_version: str
    source: DataSource


class SimulationUpdate(BaseModel):
    speed: float | None = Field(default=None, ge=0.1, le=20)
    seed: int | None = Field(default=None, ge=0, le=2**31 - 1)
