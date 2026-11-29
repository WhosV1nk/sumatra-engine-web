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
    baseline_value: float | None = None  # configured starting condition
    status: HealthStatus
    confidence: float | None = Field(default=None, ge=0, le=1)  # data coverage, not accuracy
    method: str
    source: DataSource
    data_quality: str = "none"  # good | partial | none | no_sensors
    supporting_sensor_ids: list[str] = Field(default_factory=list)
    anomaly_ids: list[str] = Field(default_factory=list)
    recommendation: str | None = None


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

SensorValue = float | bool | str | dict[str, Any] | None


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
    quality: str = "valid"  # valid | missing | invalid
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
    active_faults: list[str] = Field(default_factory=list)
    fault_log: list["FaultEvent"] = Field(default_factory=list)


class SimulationUpdate(BaseModel):
    speed: float | None = Field(default=None, ge=0.1, le=20)
    seed: int | None = Field(default=None, ge=0, le=2**31 - 1)


# --- Milestone 3: intelligence engine ---------------------------------------


class Severity(StrEnum):
    low = "low"
    medium = "medium"
    high = "high"


class AnomalyStatus(StrEnum):
    new = "new"
    active = "active"
    resolved = "resolved"
    dismissed = "dismissed"


class AnomalyEvidence(BaseModel):
    rule: str
    threshold: float | str | None
    observed: float | str | None  # latest violating observation
    peak: float | str | None  # worst observation so far
    window_start_t: float
    window_end_t: float
    clear_after_s: float | None = None


class Anomaly(BaseModel):
    """PRD §5.5 / §11.6. Times are simulation seconds (`t`)."""

    anomaly_id: str
    t: float  # detection time
    onset_t: float  # when the condition first held
    component_id: str
    sensor_ids: list[str]
    type: str
    severity: Severity
    confidence: float = Field(ge=0, le=1)  # detection strength
    description: str
    recommendation: str
    evidence: AnomalyEvidence
    status: AnomalyStatus
    resolved_t: float | None = None
    source: DataSource = DataSource.simulation


class AnomalyUpdate(BaseModel):
    status: AnomalyStatus  # only "dismissed" is accepted


class FaultInfo(BaseModel):
    fault_id: str
    name: str
    description: str
    component_id: str
    sensor_ids: list[str]
    one_shot: bool


class FaultEvent(BaseModel):
    fault_id: str
    action: str  # inject | clear
    t: float


class FaultRequest(BaseModel):
    fault_id: str


SimulationInfo.model_rebuild()


# --- Milestone 4: predictive maintenance ------------------------------------


class RiskLevel(StrEnum):
    none = "none"  # no indicator or not enough data
    low = "low"  # no significant trend toward the limit, or crossing beyond the horizon
    medium = "medium"
    high = "high"
    exceeded = "exceeded"  # indicator already beyond its limit


class TrendState(StrEnum):
    insufficient_data = "insufficient_data"
    stable = "stable"
    levelling_off = "levelling_off"
    trending = "trending"
    exceeded = "exceeded"


class TrendPoint(BaseModel):
    t: float
    v: float


class TrendFit(BaseModel):
    method: str
    slope_per_s: float
    intercept: float
    r2: float
    t_stat: float
    n: int
    window_start_t: float
    window_end_t: float


class ForecastPoint(BaseModel):
    t: float
    v: float
    lo: float
    hi: float


class IndicatorForecast(BaseModel):
    """Trend-based projection of one degradation indicator (PRD §5.6). Times are sim seconds."""

    indicator_id: str
    component_id: str
    name: str
    unit: str
    limit: float
    direction: str  # rising | falling
    state: TrendState
    current: float | None
    fit: TrendFit | None
    eta_s: float | None  # time until the fitted trend reaches the limit
    eta_low_s: float | None  # earliest plausible (steeper slope)
    eta_high_s: float | None  # latest plausible; None = beyond horizon / not converging
    crossing_t: float | None
    risk: RiskLevel
    confidence: float = Field(ge=0, le=1)
    projection: list[ForecastPoint]
    explanation: str
    assumptions: list[str]
    source: DataSource = DataSource.simulation


class IndicatorTrend(BaseModel):
    indicator_id: str
    component_id: str
    name: str
    unit: str
    limit: float
    direction: str
    sample_period_s: float
    samples: list[TrendPoint]
    fit: TrendFit | None


class HealthHistoryPoint(BaseModel):
    t: float
    health_value: float
    status: HealthStatus
    confidence: float | None


class HealthHistory(BaseModel):
    component_id: str
    samples: list[HealthHistoryPoint]


class RecommendationStatus(StrEnum):
    open = "open"
    closed = "closed"


class MaintenanceEvidence(BaseModel):
    indicator_id: str
    current: float | None
    limit: float
    slope_per_min: float | None
    eta_s: float | None
    eta_low_s: float | None
    eta_high_s: float | None
    r2: float | None
    anomaly_ids: list[str]


class MaintenanceRecommendation(BaseModel):
    """PRD §5.6 recommendation format."""

    recommendation_id: str
    component_id: str
    indicator_id: str
    reason: str
    evidence: MaintenanceEvidence
    risk: RiskLevel
    action: str
    confidence: float = Field(ge=0, le=1)
    status: RecommendationStatus
    generated_t: float
    updated_t: float
    closed_t: float | None = None
    generated_at: datetime
    assumptions: list[str]
    source: DataSource = DataSource.simulation


class MaintenanceSummary(BaseModel):
    vehicle_id: str
    sim_time: float
    disclaimer: str
    component_risks: dict[str, RiskLevel]
    recommendations: list[MaintenanceRecommendation]
