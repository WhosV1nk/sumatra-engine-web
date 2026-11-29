"use client";

import { create } from "zustand";
import { api } from "./api";
import type {
  Anomaly,
  Component,
  FaultInfo,
  MaintenanceSummary,
  CrashSimulationInfo,
  Incident,
  Scenario,
  HealthAssessment,
  Sensor,
  SensorStatus,
  SensorValue,
  SimulationInfo,
  Vehicle,
  VehicleHealth,
  VehicleState,
} from "./types";

// PRD §15.1. Backend data and UI state are kept in separate slices: the frontend
// never computes health itself, it only displays what the API returned.

export type Overlay = "none" | "health" | "sensor" | "anomaly" | "risk" | "damage";
export type CameraView = "iso" | "front" | "rear" | "left" | "right" | "top" | "interior";
export type LiveConnection = "idle" | "connecting" | "open" | "closed";
type LoadState = "idle" | "loading" | "ready" | "error";

/** Client-side chart window. The backend keeps 600 s; we buffer this much for display. */
export const SERIES_WINDOW_S = 120;

export interface Point {
  t: number;
  v: number;
}

interface BackendSlice {
  load: LoadState;
  error: string | null;
  vehicle: Vehicle | null;
  vehicleState: VehicleState | null;
  components: Component[];
  sensors: Sensor[];
  health: VehicleHealth | null;
  lastSync: number | null;
}

/** Streamed from the backend simulation (Milestone 2). Display buffer only. */
interface LiveSlice {
  live: LiveConnection;
  sim: SimulationInfo | null;
  simTime: number;
  sensorStatus: Record<string, SensorStatus>;
  latest: Record<string, { t: number; value: SensorValue }>;
  series: Record<string, Point[]>;
  simError: string | null;
  /** Milestone 3: detected anomalies by id (backend-authoritative). */
  anomalies: Record<string, Anomaly>;
  faults: FaultInfo[];
  /** Milestone 4: risks + recommendations (backend-authoritative). */
  maintenance: MaintenanceSummary | null;
  /** Milestone 5: latest crash simulation and the incident the vehicle is in (post-event). */
  crash: CrashSimulationInfo | null;
  activeIncident: Incident | null;
  scenarios: Scenario[];
}

interface UiSlice {
  selectedComponentId: string | null;
  hoveredComponentId: string | null;
  selectedSensorId: string | null;
  selectedAnomalyId: string | null;
  /** Evidence navigation: show this sensor around time t on the Sensors page. */
  sensorFocus: { sensorId: string; t: number } | null;
  overlay: Overlay;
  xray: boolean;
  cameraView: CameraView;
  cameraNonce: number; // bump to re-apply the same preset (Reset)
}

interface Actions {
  bootstrap: () => Promise<void>;
  selectComponent: (id: string | null) => void;
  hoverComponent: (id: string | null) => void;
  selectSensor: (id: string | null) => void;
  setOverlay: (o: Overlay) => void;
  setXray: (on: boolean) => void;
  setCameraView: (v: CameraView) => void;
  simControl: (action: "start" | "pause" | "reset") => Promise<void>;
  simUpdate: (body: { speed?: number; seed?: number }) => Promise<void>;
  selectAnomaly: (id: string | null) => void;
  focusSensor: (sensorId: string, t: number) => void;
  clearSensorFocus: () => void;
  setFault: (faultId: string, on: boolean) => Promise<void>;
  dismissAnomaly: (id: string) => Promise<void>;
}

export type AppState = BackendSlice & LiveSlice & UiSlice & Actions;

// Components that sit inside the body shell; selecting one turns on x-ray.
export const INTERNAL_CATEGORIES = new Set([
  "powertrain",
  "electrical",
  "braking",
  "suspension",
  "steering",
  "structure",
]);

export const useApp = create<AppState>((set, get) => ({
  load: "idle",
  error: null,
  vehicle: null,
  vehicleState: null,
  components: [],
  sensors: [],
  health: null,
  lastSync: null,

  live: "idle",
  sim: null,
  simTime: 0,
  sensorStatus: {},
  latest: {},
  series: {},
  simError: null,
  anomalies: {},
  faults: [],
  maintenance: null,
  crash: null,
  activeIncident: null,
  scenarios: [],

  selectedComponentId: null,
  hoveredComponentId: null,
  selectedSensorId: null,
  selectedAnomalyId: null,
  sensorFocus: null,
  overlay: "health",
  xray: false,
  cameraView: "iso",
  cameraNonce: 0,

  bootstrap: async () => {
    if (get().load === "loading") return;
    set({ load: "loading", error: null });
    try {
      const [vehicle] = await api.vehicles();
      if (!vehicle) throw new Error("No vehicle configured");
      const id = vehicle.vehicle_id;
      const [vehicleState, components, sensors, health, faults, scenarios] = await Promise.all([
        api.vehicleState(id),
        api.components(id),
        api.sensors(id),
        api.vehicleHealth(id),
        api.faults(),
        api.scenarios(),
      ]);
      set({
        load: "ready",
        vehicle,
        vehicleState,
        components,
        sensors,
        health,
        faults,
        scenarios,
        lastSync: Date.now(),
        selectedSensorId: get().selectedSensorId ?? sensors[0]?.sensor_id ?? null,
      });
      if (vehicleState.active_incident_id) {
        api
          .incident(vehicleState.active_incident_id)
          .then((activeIncident) => set({ activeIncident }))
          .catch(() => undefined);
      }
    } catch (e) {
      set({ load: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },

  selectComponent: (id) => {
    const comp = get().components.find((c) => c.component_id === id);
    set({
      selectedComponentId: id,
      ...(comp && INTERNAL_CATEGORIES.has(comp.category) ? { xray: true } : {}),
    });
  },
  hoverComponent: (id) => set({ hoveredComponentId: id }),
  selectSensor: (id) => set({ selectedSensorId: id }),
  setOverlay: (overlay) => set({ overlay }),
  setXray: (xray) => set({ xray }),
  setCameraView: (cameraView) => set((s) => ({ cameraView, cameraNonce: s.cameraNonce + 1 })),

  // Controls only send commands; the resulting state arrives over the WebSocket.
  simControl: async (action) => {
    const id = get().vehicleState?.simulation_id;
    if (!id) return;
    try {
      const sim = await api.simControl(id, action);
      set({ sim, simError: null });
    } catch (e) {
      set({ simError: e instanceof Error ? e.message : String(e) });
    }
  },
  selectAnomaly: (selectedAnomalyId) => set({ selectedAnomalyId }),
  focusSensor: (sensorId, t) => set({ selectedSensorId: sensorId, sensorFocus: { sensorId, t } }),
  clearSensorFocus: () => set({ sensorFocus: null }),
  setFault: async (faultId, on) => {
    const id = get().vehicleState?.simulation_id;
    if (!id) return;
    try {
      const sim = on ? await api.injectFault(id, faultId) : await api.clearFault(id, faultId);
      set({ sim, simError: null });
    } catch (e) {
      set({ simError: e instanceof Error ? e.message : String(e) });
    }
  },
  dismissAnomaly: async (anomalyId) => {
    try {
      const a = await api.dismissAnomaly(anomalyId);
      set((s) => ({ anomalies: { ...s.anomalies, [a.anomaly_id]: a }, simError: null }));
    } catch (e) {
      set({ simError: e instanceof Error ? e.message : String(e) });
    }
  },
  simUpdate: async (body) => {
    const id = get().vehicleState?.simulation_id;
    if (!id) return;
    try {
      const sim = await api.simUpdate(id, body);
      set({ sim, simError: null });
    } catch (e) {
      set({ simError: e instanceof Error ? e.message : String(e) });
    }
  },
}));

// --- selectors -------------------------------------------------------------

export function healthFor(state: AppState, componentId: string): HealthAssessment | undefined {
  return state.health?.components.find((h) => h.component_id === componentId);
}

export function componentByNode(state: AppState, node: string): Component | undefined {
  return state.components.find((c) => c.mapped_3d_node === node);
}

export const isOpen = (a: Anomaly) => a.status === "new" || a.status === "active";

export function anomaliesFor(state: Pick<AppState, "anomalies">, componentId: string): Anomaly[] {
  return Object.values(state.anomalies)
    .filter((a) => a.component_id === componentId)
    .sort((a, b) => b.t - a.t);
}
