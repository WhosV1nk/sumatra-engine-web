"use client";

import { create } from "zustand";
import { api } from "./api";
import { clamp } from "./replay";
import type { Incident, ReplayData } from "./types";

/**
 * Replay state (PRD §15.1 replay_state). A separate store from the live vehicle
 * so replay can never overwrite live state (PRD §15.2).
 *
 * `t` changes every animation frame (read imperatively by the 3D scene);
 * `cursor` follows it at ~12 Hz for React panels and charts.
 */

export type ReplayOverlay = "damage" | "none";

interface ReplayStore {
  incidentId: string | null;
  incident: Incident | null;
  data: ReplayData | null;
  load: "idle" | "loading" | "ready" | "error";
  error: string | null;
  t: number;
  cursor: number;
  playing: boolean;
  speed: number;
  overlay: ReplayOverlay;
  open: (incidentId: string) => Promise<void>;
  close: () => void;
  setT: (t: number) => void;
  seek: (t: number) => void;
  play: () => void;
  pause: () => void;
  setSpeed: (s: number) => void;
  setOverlay: (o: ReplayOverlay) => void;
  setIncident: (i: Incident) => void;
}

export const tRange = (d: ReplayData | null): [number, number] =>
  d && d.t.length ? [d.t[0], d.t[d.t.length - 1]] : [0, 0];

let lastCursor = 0;

export const useReplay = create<ReplayStore>((set, get) => ({
  incidentId: null,
  incident: null,
  data: null,
  load: "idle",
  error: null,
  t: 0,
  cursor: 0,
  playing: false,
  speed: 0.25,
  overlay: "damage",

  open: async (incidentId) => {
    if (get().incidentId === incidentId && get().load !== "error") return;
    set({ incidentId, incident: null, data: null, load: "loading", error: null, playing: false });
    try {
      const [incident, data] = await Promise.all([api.incident(incidentId), api.replay(incidentId)]);
      if (get().incidentId !== incidentId) return; // navigated away meanwhile
      const start = clamp(-1, data.t[0], data.t[data.t.length - 1]);
      set({ incident, data, load: "ready", t: start, cursor: start });
    } catch (e) {
      if (get().incidentId === incidentId)
        set({ load: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },
  close: () => set({ incidentId: null, incident: null, data: null, load: "idle", playing: false }),

  // called every frame by the clock; cursor is throttled
  setT: (t) => {
    const now = performance.now();
    if (now - lastCursor > 80) {
      lastCursor = now;
      set({ t, cursor: t });
    } else set({ t });
  },
  seek: (t) => {
    const [lo, hi] = tRange(get().data);
    const x = clamp(t, lo, hi);
    set({ t: x, cursor: x });
  },
  play: () => {
    const [lo, hi] = tRange(get().data);
    if (get().t >= hi) set({ t: lo, cursor: lo }); // restart from the beginning when at the end
    set({ playing: true });
  },
  pause: () => set((s) => ({ playing: false, cursor: s.t })),
  setSpeed: (speed) => set({ speed }),
  setOverlay: (overlay) => set({ overlay }),
  setIncident: (incident) => set({ incident }),
}));

// Dev-only handle for debugging the replay clock from the browser console.
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  (window as unknown as { __replay?: typeof useReplay }).__replay = useReplay;
}
