"use client";

import { api } from "./api";
import { SERIES_WINDOW_S, useApp, type Point } from "./store";
import type { LiveEvent, SensorValue } from "./types";

/**
 * WebSocket client for /ws/vehicles/{id}/state (PRD §12.8).
 *
 * Next's dev rewrites don't proxy WebSockets, so the socket goes straight to the
 * API origin. Override with NEXT_PUBLIC_SUMATRA_WS_ORIGIN (e.g. wss://api.example).
 */

let socket: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let backoff = 1000;
let wanted: string | null = null;

let generation = 0; // invalidates in-flight connection attempts

/**
 * Where to connect and, when the backend is protected, a short-lived signed
 * token: both come from the Next.js server (src/app/api/ws-token/route.ts),
 * so the browser never holds the deployment secret.
 */
async function wsTarget(vehicleId: string): Promise<string> {
  const res = await fetch(`/api/ws-token?vehicle_id=${encodeURIComponent(vehicleId)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`ws-token HTTP ${res.status}`);
  const { ws_origin, token } = (await res.json()) as { ws_origin: string; token: string | null };
  const origin = process.env.NEXT_PUBLIC_SUMATRA_WS_ORIGIN || ws_origin;
  const qs = token ? `?token=${encodeURIComponent(token)}` : "";
  return `${origin}/ws/vehicles/${encodeURIComponent(vehicleId)}/state${qs}`;
}

const isNum = (v: SensorValue): v is number => typeof v === "number" && Number.isFinite(v);

function trim(points: Point[], now: number) {
  const cutoff = now - SERIES_WINDOW_S;
  let i = 0;
  while (i < points.length && points[i].t < cutoff) i++;
  return i ? points.slice(i) : points;
}

/** Fill chart buffers from REST history (on connect / reconnect). */
async function backfill() {
  const { sensors } = useApp.getState();
  const results = await Promise.allSettled(
    sensors.map((s) => api.sensorHistory(s.sensor_id, SERIES_WINDOW_S, SERIES_WINDOW_S * 10)),
  );
  const series: Record<string, Point[]> = {};
  results.forEach((r) => {
    if (r.status !== "fulfilled") return;
    series[r.value.sensor_id] = r.value.samples.flatMap((s) =>
      isNum(s.value) ? [{ t: s.t, v: s.value }] : [],
    );
  });
  // Merge: keep any streamed points newer than the backfill.
  useApp.setState((st) => {
    const merged: Record<string, Point[]> = {};
    for (const id of new Set([...Object.keys(series), ...Object.keys(st.series)])) {
      const base = series[id] ?? [];
      const lastT = base.at(-1)?.t ?? -Infinity;
      merged[id] = base.concat((st.series[id] ?? []).filter((p) => p.t > lastT));
    }
    return { series: merged };
  });
}

function handle(ev: LiveEvent) {
  switch (ev.event_type) {
    case "snapshot": {
      const { simulation, sensor_state, health, anomalies, maintenance, crash } = ev.payload;
      const latest: Record<string, { t: number; value: SensorValue }> = {};
      sensor_state.readings.forEach((r) => (latest[r.sensor_id] = { t: r.t, value: r.value }));
      useApp.setState({
        sim: simulation,
        simTime: sensor_state.sim_time,
        sensorStatus: sensor_state.statuses,
        latest,
        series: {},
        health,
        anomalies: Object.fromEntries(anomalies.map((a) => [a.anomaly_id, a])),
        maintenance,
        crash,
        ...(simulation.active_incident_id ? {} : { activeIncident: null }),
      });
      void backfill();
      return;
    }
    case "simulation_status": {
      const { simulation, statuses } = ev.payload;
      const wasReset = simulation.status === "idle" && simulation.sim_time === 0;
      useApp.setState((st) => ({
        sim: simulation,
        sensorStatus: statuses,
        simTime: simulation.sim_time,
        vehicleState: st.vehicleState && {
          ...st.vehicleState,
          simulation_active: simulation.status === "running",
          mode: simulation.mode,
          active_incident_id: simulation.active_incident_id,
          sensors_available: Object.values(statuses).filter((x) => x === "simulated" || x === "active")
            .length,
        },
        ...(simulation.active_incident_id ? {} : { activeIncident: null }),
        ...(wasReset
          ? { latest: {}, series: {}, anomalies: {}, selectedAnomalyId: null, sensorFocus: null }
          : {}),
      }));
      return;
    }
    case "anomaly_update": {
      const a = ev.payload.anomaly;
      useApp.setState((st) => ({ anomalies: { ...st.anomalies, [a.anomaly_id]: a } }));
      return;
    }
    case "crash_status": {
      useApp.setState({ crash: ev.payload.simulation });
      return;
    }
    case "incident_created": {
      useApp.setState({ activeIncident: ev.payload.incident });
      return;
    }
    case "maintenance_update": {
      useApp.setState({ maintenance: ev.payload });
      return;
    }
    case "health_update": {
      const health = ev.payload.health;
      useApp.setState((st) => ({
        health,
        vehicleState: st.vehicleState && { ...st.vehicleState, status: health.status },
      }));
      return;
    }
    case "sensor_status": {
      const statuses = ev.payload.statuses;
      useApp.setState((st) => ({
        sensorStatus: statuses,
        vehicleState: st.vehicleState && {
          ...st.vehicleState,
          sensors_available: Object.values(statuses).filter((x) => x === "simulated" || x === "active")
            .length,
        },
      }));
      return;
    }
    case "sensor_update": {
      const { samples, sim_time } = ev.payload;
      if (!samples.length) return;
      useApp.setState((st) => {
        const add: Record<string, Point[]> = {};
        for (const s of samples) {
          for (const [id, v] of Object.entries(s.values)) {
            if (isNum(v)) (add[id] ??= []).push({ t: s.t, v });
          }
        }
        const series = { ...st.series };
        for (const [id, pts] of Object.entries(add))
          series[id] = trim((series[id] ?? []).concat(pts), sim_time);
        const last = samples[samples.length - 1];
        const latest = { ...st.latest };
        for (const [id, v] of Object.entries(last.values)) latest[id] = { t: last.t, value: v };
        return { series, latest, simTime: sim_time };
      });
      return;
    }
  }
}

function scheduleRetry() {
  if (!wanted) return;
  const target = wanted;
  retry = setTimeout(() => wanted === target && void open(target), backoff);
  backoff = Math.min(backoff * 2, 8000);
}

async function open(vehicleId: string) {
  const gen = ++generation;
  useApp.setState({ live: "connecting" });
  let url: string;
  try {
    url = await wsTarget(vehicleId); // fresh token on every (re)connect
  } catch {
    if (gen !== generation) return;
    useApp.setState({ live: "closed" });
    scheduleRetry();
    return;
  }
  if (gen !== generation || wanted !== vehicleId) return; // superseded meanwhile
  const ws = new WebSocket(url);
  socket = ws;
  ws.onopen = () => {
    backoff = 1000;
    useApp.setState({ live: "open" });
  };
  ws.onmessage = (m) => {
    try {
      handle(JSON.parse(m.data as string) as LiveEvent);
    } catch (e) {
      console.error("bad live event", e);
    }
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    useApp.setState({ live: "closed" });
    scheduleRetry();
  };
}

export function connectLive(vehicleId: string) {
  if (wanted === vehicleId && (socket || useApp.getState().live === "connecting")) return;
  disconnectLive();
  wanted = vehicleId;
  void open(vehicleId);
}

export function disconnectLive() {
  wanted = null;
  generation++;
  if (retry) clearTimeout(retry);
  retry = null;
  const ws = socket;
  socket = null;
  ws?.close();
  useApp.setState({ live: "idle" });
}
