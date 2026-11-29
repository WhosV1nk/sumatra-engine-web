"""API contract (PRD §11). These Pydantic models are the source of truth for the
JSON shapes; the frontend mirrors them in `frontend/src/lib/types.ts`."""

from datetime import datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field, model_validator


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
    damage: str | None = None  # collision damage category while in post-event state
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
    active_incident_id: str | None = None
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
    mode: str  # normal | collision
    name: str = ""
    description: str
    scenario_type: str | None = None
    directions: list[str] | None = None
    locations: list[str] | None = None
    defaults: dict[str, Any] | None = None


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
    active_incident_id: str | None = None  # set while the vehicle is in its post-event state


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


# --- Milestone 5: crash simulation & incidents -------------------------------

SEAT_IDS = ("driver", "front_passenger", "rear_left", "rear_right")


class CrashScenarioType(StrEnum):
    front_impact = "front_impact"
    side_impact = "side_impact"
    rear_impact = "rear_impact"
    rollover = "rollover"


class CrashSeverity(StrEnum):
    low = "low"
    medium = "medium"
    high = "high"


class Maneuver(StrEnum):
    none = "none"
    brake = "brake"
    swerve_left = "swerve_left"
    swerve_right = "swerve_right"


class BeltState(StrEnum):
    fastened = "fastened"
    unfastened = "unfastened"
    unknown = "unknown"


CRASH_DIRECTIONS = {
    CrashScenarioType.front_impact: ("front",),
    CrashScenarioType.rear_impact: ("rear",),
    CrashScenarioType.side_impact: ("left", "right"),
    CrashScenarioType.rollover: ("left", "right"),
}
CRASH_LOCATIONS = {
    CrashScenarioType.front_impact: ("center", "left_offset", "right_offset"),
    CrashScenarioType.rear_impact: ("center", "left_offset", "right_offset"),
    CrashScenarioType.side_impact: ("front", "center", "rear"),
    CrashScenarioType.rollover: ("center",),
}


class CrashConfig(BaseModel):
    """PRD §13.5 crash scenario configuration (validated)."""

    scenario_type: CrashScenarioType
    vehicle_speed_kmh: float = Field(default=60, ge=0, le=150)
    other_vehicle_speed_kmh: float = Field(default=50, ge=0, le=150)  # striking vehicle (side/rear)
    impact_direction: str | None = None  # front | rear | left | right; defaulted per type
    severity: CrashSeverity = CrashSeverity.medium
    impact_location: str | None = None  # defaulted per type
    pre_event_s: float = Field(default=5, ge=2, le=10)
    post_event_s: float = Field(default=5, ge=3, le=10)
    maneuver: Maneuver = Maneuver.none
    occupancy: dict[str, bool] = Field(
        default_factory=lambda: {"driver": True, "front_passenger": True, "rear_left": False, "rear_right": False}
    )
    seatbelts: dict[str, BeltState] = Field(default_factory=dict)
    seed: int = Field(default=12345, ge=0, le=2**31 - 1)

    @model_validator(mode="after")
    def _check(self) -> "CrashConfig":
        t = self.scenario_type
        if self.impact_direction is None:
            self.impact_direction = CRASH_DIRECTIONS[t][0]
        if self.impact_direction not in CRASH_DIRECTIONS[t]:
            raise ValueError(f"impact_direction for {t} must be one of {list(CRASH_DIRECTIONS[t])}")
        if self.impact_location is None:
            self.impact_location = "center"
        if self.impact_location not in CRASH_LOCATIONS[t]:
            raise ValueError(f"impact_location for {t} must be one of {list(CRASH_LOCATIONS[t])}")
        unknown = (set(self.occupancy) | set(self.seatbelts)) - set(SEAT_IDS)
        if unknown:
            raise ValueError(f"unknown seats {sorted(unknown)}")
        self.occupancy = {s: bool(self.occupancy.get(s, False)) for s in SEAT_IDS}
        self.seatbelts = {
            s: self.seatbelts.get(s, BeltState.fastened if self.occupancy[s] else BeltState.unknown)
            for s in SEAT_IDS
        }
        if t == CrashScenarioType.front_impact and self.vehicle_speed_kmh < 5:
            raise ValueError("front impact needs vehicle_speed_kmh >= 5")
        if t == CrashScenarioType.rollover and self.vehicle_speed_kmh < 30:
            raise ValueError("rollover needs vehicle_speed_kmh >= 30")
        if t == CrashScenarioType.side_impact and self.other_vehicle_speed_kmh < 10:
            raise ValueError("side impact needs other_vehicle_speed_kmh >= 10")
        if t == CrashScenarioType.rear_impact and self.other_vehicle_speed_kmh < self.vehicle_speed_kmh + 5:
            raise ValueError("rear impact needs the striking vehicle at least 5 km/h faster")
        return self


class CrashScenario(BaseModel):
    scenario_id: str
    scenario_type: CrashScenarioType
    name: str
    description: str
    directions: list[str]
    locations: list[str]
    defaults: CrashConfig


class CrashState(StrEnum):
    """PRD §5.7 simulation state machine."""

    idle = "idle"
    configuring = "configuring"
    ready = "ready"
    running = "running"
    event_detected = "event_detected"
    post_event = "post_event"
    replay = "replay"
    completed = "completed"
    failed = "failed"


class CrashSimulationInfo(BaseModel):
    simulation_id: str
    vehicle_id: str
    scenario_id: str
    mode: str = "collision"
    state: CrashState
    progress: float = Field(ge=0, le=1)
    config: CrashConfig
    incident_id: str | None = None
    error: str | None = None
    created_at: datetime
    simulation_version: str
    source: DataSource = DataSource.simulation


class CrashCreate(CrashConfig):
    scenario_id: str | None = None  # defaults to f"{scenario_type}_v1"


class DamageCategory(StrEnum):
    none = "none"
    minor = "minor"
    moderate = "moderate"
    severe = "severe"


class DamageAssessment(BaseModel):
    """PRD §13.7. A scenario-based estimate, not a structural calculation."""

    component_id: str
    category: DamageCategory
    severity: float = Field(ge=0, le=1)
    confidence: float = Field(ge=0, le=1)
    zone: str  # direct | adjacent | indirect
    scenario_source: str
    timestamp_offset_ms: int
    explanation: str


class OccupancyState(StrEnum):
    occupied = "occupied"
    unoccupied = "unoccupied"
    unknown = "unknown"
    unavailable = "unavailable"


class OccupantAssessmentState(StrEnum):
    """PRD §5.10 assessment states."""

    no_assessment = "no_assessment"
    assessment_available = "assessment_available"
    potentially_high_risk_event = "potentially_high_risk_event"
    further_assessment_recommended = "further_assessment_recommended"
    uncertain = "uncertain"


class OccupantAssessment(BaseModel):
    """PRD §11.9. Never a medical diagnosis (PRD §5.10 safety restrictions)."""

    incident_id: str
    seat_id: str
    occupancy: OccupancyState
    seatbelt: BeltState
    assessment: OccupantAssessmentState
    message: str
    confidence: float = Field(ge=0, le=1)
    evidence: dict[str, Any]
    source: DataSource = DataSource.simulation


class IncidentEvent(BaseModel):
    """PRD §11.8. Offsets are relative to event zero (impact / rollover detection)."""

    event_id: str
    incident_id: str
    timestamp_offset_ms: int
    type: str
    label: str
    data: dict[str, Any] = Field(default_factory=dict)


class CrashMetrics(BaseModel):
    event_zero_scenario_t: float  # scenario seconds at which event time = 0
    speed_at_impact_kmh: float
    delta_v_kmh: float  # measured from the acceleration pulse
    peak_accel_g: float
    peak_offset_ms: int
    pulse_duration_ms: int
    max_roll_deg: float
    rest_offset_ms: int | None


class IncidentStatus(StrEnum):
    new = "new"
    under_review = "under_review"
    completed = "completed"
    archived = "archived"


class IncidentSummary(BaseModel):
    incident_id: str
    vehicle_id: str
    timestamp: datetime
    type: str
    classification: str
    severity: CrashSeverity
    status: IncidentStatus
    source: DataSource


class Incident(IncidentSummary):
    """PRD §5.8 incident record."""

    simulation_id: str
    simulation_version: str
    scenario_id: str
    scenario: CrashConfig
    seed: int
    metrics: CrashMetrics
    summary: str
    uncertainty: str
    damage: list[DamageAssessment]
    occupants: list[OccupantAssessment]
    timeline: list[IncidentEvent]


class IncidentUpdate(BaseModel):
    status: IncidentStatus


class Pose(BaseModel):
    t: float  # event-relative seconds
    x: float
    y: float
    heading_deg: float
    roll_deg: float
    pitch_deg: float
    speed_kmh: float


class ReplayData(BaseModel):
    """PRD §14.1. Columnar samples on the shared event-relative clock (PRD §5.9)."""

    incident_id: str
    sample_rate_hz: float
    t: list[float]  # event-relative seconds
    sensors: dict[str, list[Any]]
    units: dict[str, str]
    poses: list[Pose]
    markers: list[IncidentEvent]
    damage_applied_offset_ms: int
    damage: list[DamageAssessment]
    occupants: list[OccupantAssessment]


class IncidentSignals(BaseModel):
    incident_id: str
    sample_rate_hz: float
    t: list[float]
    sensors: dict[str, list[Any]]
    units: dict[str, str]
