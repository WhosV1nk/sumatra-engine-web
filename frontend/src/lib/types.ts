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
  status: HealthStatus;
  confidence: number | null;
  method: string;
  source: DataSource;
  supporting_sensor_ids: string[];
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
  simulation_active: boolean;
  source: DataSource;
  sensors_total: number;
  sensors_available: number;
}
