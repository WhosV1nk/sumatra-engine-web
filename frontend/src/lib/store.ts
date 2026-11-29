"use client";

import { create } from "zustand";
import { api } from "./api";
import type { Component, HealthAssessment, Sensor, Vehicle, VehicleHealth, VehicleState } from "./types";

// PRD §15.1. Backend data and UI state are kept in separate slices: the frontend
// never computes health itself, it only displays what the API returned.

export type Overlay = "none" | "health";
export type CameraView = "iso" | "front" | "rear" | "left" | "right" | "top" | "interior";
type LoadState = "idle" | "loading" | "ready" | "error";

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

interface UiSlice {
  selectedComponentId: string | null;
  hoveredComponentId: string | null;
  overlay: Overlay;
  xray: boolean;
  cameraView: CameraView;
  cameraNonce: number; // bump to re-apply the same preset (Reset)
}

interface Actions {
  bootstrap: () => Promise<void>;
  selectComponent: (id: string | null) => void;
  hoverComponent: (id: string | null) => void;
  setOverlay: (o: Overlay) => void;
  setXray: (on: boolean) => void;
  setCameraView: (v: CameraView) => void;
}

export type AppState = BackendSlice & UiSlice & Actions;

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

  selectedComponentId: null,
  hoveredComponentId: null,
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
      const [vehicleState, components, sensors, health] = await Promise.all([
        api.vehicleState(id),
        api.components(id),
        api.sensors(id),
        api.vehicleHealth(id),
      ]);
      set({ load: "ready", vehicle, vehicleState, components, sensors, health, lastSync: Date.now() });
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
  setOverlay: (overlay) => set({ overlay }),
  setXray: (xray) => set({ xray }),
  setCameraView: (cameraView) => set((s) => ({ cameraView, cameraNonce: s.cameraNonce + 1 })),
}));

// --- selectors -------------------------------------------------------------

export function healthFor(state: AppState, componentId: string): HealthAssessment | undefined {
  return state.health?.components.find((h) => h.component_id === componentId);
}

export function componentByNode(state: AppState, node: string): Component | undefined {
  return state.components.find((c) => c.mapped_3d_node === node);
}
