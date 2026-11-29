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
  | {
      event_type: "sensor_status";
      timestamp: string;
      vehicle_id: string;
      payload: { statuses: Record<string, SensorStatus> };
    };
