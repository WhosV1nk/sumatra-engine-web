"""API contract (PRD §11). These Pydantic models are the source of truth for the
JSON shapes; the frontend mirrors them in `frontend/src/lib/types.ts`."""

from datetime import datetime
from enum import StrEnum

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
    simulation_active: bool
    source: DataSource
    sensors_total: int
    sensors_available: int


class SystemHealth(BaseModel):
    status: str
    api_version: str
    simulation_version: str
    timestamp: datetime
