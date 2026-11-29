// Mirrors backend/app/schemas.py (PRD §11). Keep in sync until codegen is added.

export type DataSource = "simulation" | "hardware";
export type HealthStatus = "normal" | "attention" | "degraded" | "critical" | "unknown";
export type SensorStatus = "active" | "degraded" | "offline" | "invalid" | "simulated";

export interface Vehicle {
  vehicle_id: string;
  model: string;
  configuration_id: string;
  state: string;
  data_source: DataSource;
}

export interface Component {
  component_id: string;
  vehicle_id: string;
  name: string;
  category: string;
  mapped_3d_node: string;
  description: string;
  sensor_ids: string[];
}

export interface Sensor {
  sensor_id: string;
  vehicle_id: string;
  name: string;
  type: string;
  category: string;
  unit: string;
  sampling_hz: number | null;
  component_ids: string[];
  status: SensorStatus;
  source: DataSource;
}

export interface HealthAssessment {
  component_id: string;
  timestamp: string;
  health_value: number;
  baseline_value: number | null;
  status: HealthStatus;
  confidence: number | null; // data coverage, not model accuracy
  method: string;
  source: DataSource;
  data_quality: "good" | "partial" | "none" | "no_sensors";
  supporting_sensor_ids: string[];
  anomaly_ids: string[];
  damage: DamageCategory | null;
  recommendation: string | null;
}

export interface VehicleHealth {
  vehicle_id: string;
  timestamp: string;
  health_index: number;
  status: HealthStatus;
  method: string;
  is_prototype: boolean;
  disclaimer: string;
  source: DataSource;
  components: HealthAssessment[];
}

export interface VehicleState {
  vehicle_id: string;
  timestamp: string;
  status: HealthStatus;
  mode: string;
  simulation_id: string;
  simulation_active: boolean;
  active_incident_id: string | null;
  source: DataSource;
  sensors_total: number;
  sensors_available: number;
}

// --- Milestone 2: sensor simulation ---------------------------------------

export type SensorValue = number | boolean | string | Record<string, unknown> | null;
export type SimStatus = "idle" | "running" | "paused";

export interface SensorReading {
  sensor_id: string;
  timestamp: string;
  t: number;
  value: SensorValue;
  unit: string;
  quality: string;
  source: DataSource;
}

export interface SensorSample {
  t: number;
  value: SensorValue;
}

export interface SensorHistory {
  sensor_id: string;
  unit: string;
  simulation_id: string;
  sim_epoch: string | null;
  downsampled: boolean;
  samples: SensorSample[];
}

export interface SensorState {
  vehicle_id: string;
  simulation_id: string;
  sim_time: number;
  statuses: Record<string, SensorStatus>;
  readings: SensorReading[];
}

export interface SimulationInfo {
  simulation_id: string;
  vehicle_id: string;
  scenario_id: string;
  mode: string;
  status: SimStatus;
  speed: number;
  seed: number;
  dt: number;
  sim_time: number;
  sim_epoch: string | null;
  simulation_version: string;
  source: DataSource;
  active_faults: string[];
  fault_log: FaultEvent[];
  active_incident_id: string | null;
}

// --- Milestone 3: intelligence engine -------------------------------------

export type Severity = "low" | "medium" | "high";
export type AnomalyStatus = "new" | "active" | "resolved" | "dismissed";

export interface AnomalyEvidence {
  rule: string;
  threshold: number | string | null;
  observed: number | string | null;
  peak: number | string | null;
  window_start_t: number;
  window_end_t: number;
  clear_after_s: number | null;
}

export interface Anomaly {
  anomaly_id: string;
  t: number;
  onset_t: number;
  component_id: string;
  sensor_ids: string[];
  type: string;
  severity: Severity;
  confidence: number;
  description: string;
  recommendation: string;
  evidence: AnomalyEvidence;
  status: AnomalyStatus;
  resolved_t: number | null;
  source: DataSource;
}

export interface FaultInfo {
  fault_id: string;
  name: string;
  description: string;
  component_id: string;
  sensor_ids: string[];
  one_shot: boolean;
}

export interface FaultEvent {
  fault_id: string;
  action: "inject" | "clear" | "expired";
  t: number;
}

// --- Milestone 4: predictive maintenance ----------------------------------

export type RiskLevel = "none" | "low" | "medium" | "high" | "exceeded";
export type TrendState = "insufficient_data" | "stable" | "levelling_off" | "trending" | "exceeded";

export interface TrendPoint {
  t: number;
  v: number;
}

export interface TrendFit {
  method: string;
  slope_per_s: number;
  intercept: number;
  r2: number;
  t_stat: number;
  n: number;
  window_start_t: number;
  window_end_t: number;
}

export interface ForecastPoint {
  t: number;
  v: number;
  lo: number;
  hi: number;
}

export interface IndicatorForecast {
  indicator_id: string;
  component_id: string;
  name: string;
  unit: string;
  limit: number;
  direction: "rising" | "falling";
  state: TrendState;
  current: number | null;
  fit: TrendFit | null;
  eta_s: number | null;
  eta_low_s: number | null;
  eta_high_s: number | null;
  crossing_t: number | null;
  risk: RiskLevel;
  confidence: number;
  projection: ForecastPoint[];
  explanation: string;
  assumptions: string[];
  source: DataSource;
}

export interface IndicatorTrend {
  indicator_id: string;
  component_id: string;
  name: string;
  unit: string;
  limit: number;
  direction: "rising" | "falling";
  sample_period_s: number;
  samples: TrendPoint[];
  fit: TrendFit | null;
}

export interface HealthHistoryPoint {
  t: number;
  health_value: number;
  status: HealthStatus;
  confidence: number | null;
}

export interface HealthHistory {
  component_id: string;
  samples: HealthHistoryPoint[];
}

export interface MaintenanceRecommendation {
  recommendation_id: string;
  component_id: string;
  indicator_id: string;
  reason: string;
  evidence: {
    indicator_id: string;
    current: number | null;
    limit: number;
    slope_per_min: number | null;
    eta_s: number | null;
    eta_low_s: number | null;
    eta_high_s: number | null;
    r2: number | null;
    anomaly_ids: string[];
  };
  risk: RiskLevel;
  action: string;
  confidence: number;
  status: "open" | "closed";
  generated_t: number;
  updated_t: number;
  closed_t: number | null;
  generated_at: string;
  assumptions: string[];
  source: DataSource;
}

export interface MaintenanceSummary {
  vehicle_id: string;
  sim_time: number;
  disclaimer: string;
  component_risks: Record<string, RiskLevel>;
  recommendations: MaintenanceRecommendation[];
}

// --- Milestone 5: crash simulation & incidents ------------------------------

export type SeatId = "driver" | "front_passenger" | "rear_left" | "rear_right";
export type CrashScenarioType = "front_impact" | "side_impact" | "rear_impact" | "rollover";
export type CrashSeverity = "low" | "medium" | "high";
export type BeltState = "fastened" | "unfastened" | "unknown";
export type CrashState =
  | "idle"
  | "configuring"
  | "ready"
  | "running"
  | "event_detected"
  | "post_event"
  | "replay"
  | "completed"
  | "failed";

export interface CrashConfig {
  scenario_type: CrashScenarioType;
  vehicle_speed_kmh: number;
  other_vehicle_speed_kmh: number;
  impact_direction: string | null;
  severity: CrashSeverity;
  impact_location: string | null;
  pre_event_s: number;
  post_event_s: number;
  maneuver: "none" | "brake" | "swerve_left" | "swerve_right";
  occupancy: Record<SeatId, boolean>;
  seatbelts: Record<SeatId, BeltState>;
  seed: number;
}

export interface Scenario {
  scenario_id: string;
  mode: "normal" | "collision";
  name: string;
  description: string;
  scenario_type: CrashScenarioType | null;
  directions: string[] | null;
  locations: string[] | null;
  defaults: CrashConfig | null;
}

export interface CrashSimulationInfo {
  simulation_id: string;
  vehicle_id: string;
  scenario_id: string;
  mode: string;
  state: CrashState;
  progress: number;
  config: CrashConfig;
  incident_id: string | null;
  error: string | null;
  created_at: string;
  simulation_version: string;
  source: DataSource;
}

export type DamageCategory = "none" | "minor" | "moderate" | "severe";

export interface DamageAssessment {
  component_id: string;
  category: DamageCategory;
  severity: number;
  confidence: number;
  zone: "direct" | "adjacent" | "indirect" | "outside";
  scenario_source: string;
  timestamp_offset_ms: number;
  explanation: string;
}

export type OccupantAssessmentState =
  | "no_assessment"
  | "assessment_available"
  | "potentially_high_risk_event"
  | "further_assessment_recommended"
  | "uncertain";

export interface OccupantAssessment {
  incident_id: string;
  seat_id: SeatId;
  occupancy: "occupied" | "unoccupied" | "unknown" | "unavailable";
  seatbelt: BeltState;
  assessment: OccupantAssessmentState;
  message: string;
  confidence: number;
  evidence: Record<string, number | string>;
  source: DataSource;
}

export interface IncidentEvent {
  event_id: string;
  incident_id: string;
  timestamp_offset_ms: number;
  type: string;
  label: string;
  data: Record<string, unknown>;
}

export interface CrashMetrics {
  event_zero_scenario_t: number;
  speed_at_impact_kmh: number;
  delta_v_kmh: number;
  peak_accel_g: number;
  peak_offset_ms: number;
  pulse_duration_ms: number;
  max_roll_deg: number;
  rest_offset_ms: number | null;
}

export type IncidentStatus = "new" | "under_review" | "completed" | "archived";

export interface IncidentSummary {
  incident_id: string;
  vehicle_id: string;
  timestamp: string;
  type: string;
  classification: CrashScenarioType;
  severity: CrashSeverity;
  status: IncidentStatus;
  source: DataSource;
}

export interface Incident extends IncidentSummary {
  simulation_id: string;
  simulation_version: string;
  scenario_id: string;
  scenario: CrashConfig;
  seed: number;
  metrics: CrashMetrics;
  summary: string;
  uncertainty: string;
  damage: DamageAssessment[];
  occupants: OccupantAssessment[];
  timeline: IncidentEvent[];
}

export interface Pose {
  t: number; // event-relative seconds
  x: number;
  y: number;
  heading_deg: number;
  roll_deg: number;
  pitch_deg: number;
  speed_kmh: number;
}

/** PRD §14.1 replay dataset: columnar samples on the shared event-relative clock. */
export interface ReplayData {
  incident_id: string;
  sample_rate_hz: number;
  t: number[];
  sensors: Record<string, SensorValue[]>;
  units: Record<string, string>;
  poses: Pose[];
  markers: IncidentEvent[];
  damage_applied_offset_ms: number;
  damage: DamageAssessment[];
  occupants: OccupantAssessment[];
}

export interface IncidentSignals {
  incident_id: string;
  sample_rate_hz: number;
  t: number[];
  sensors: Record<string, (number | null)[]>;
  units: Record<string, string>;
}

/** PRD §12.8 WebSocket envelope. */
export type LiveEvent =
  | {
      event_type: "snapshot";
      timestamp: string;
      vehicle_id: string;
      payload: {
        simulation: SimulationInfo;
        sensor_state: SensorState;
        health: VehicleHealth;
        anomalies: Anomaly[];
        maintenance: MaintenanceSummary;
        crash: CrashSimulationInfo | null;
      };
    }
  | {
      event_type: "simulation_status";
      timestamp: string;
      vehicle_id: string;
      payload: { simulation: SimulationInfo; statuses: Record<string, SensorStatus> };
    }
  | {
      event_type: "sensor_update";
      timestamp: string;
      vehicle_id: string;
      payload: {
        simulation_id: string;
        sim_time: number;
        samples: { t: number; values: Record<string, SensorValue> }[];
      };
    }
  | { event_type: "anomaly_update"; timestamp: string; vehicle_id: string; payload: { anomaly: Anomaly } }
  | { event_type: "health_update"; timestamp: string; vehicle_id: string; payload: { health: VehicleHealth } }
  | { event_type: "maintenance_update"; timestamp: string; vehicle_id: string; payload: MaintenanceSummary }
  | {
      event_type: "crash_status";
      timestamp: string;
      vehicle_id: string;
      payload: { simulation: CrashSimulationInfo };
    }
  | { event_type: "incident_created"; timestamp: string; vehicle_id: string; payload: { incident: Incident } }
  | {
      event_type: "sensor_status";
      timestamp: string;
      vehicle_id: string;
      payload: { statuses: Record<string, SensorStatus> };
    };
