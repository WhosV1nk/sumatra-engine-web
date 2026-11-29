/**
 * Replay clock and sampling (PRD §5.9, §14.2). Pure functions, unit-tested.
 *
 * One event-relative clock drives everything: event_time = replay_start + offset.
 * Stored samples are never regenerated; values between samples are linearly
 * interpolated for display (numbers) or held (non-numeric values).
 */

import type { IncidentEvent, Pose, ReplayData, SensorValue } from "./types";

export type ReplayPhase = "pre_event" | "event" | "post_event";

export const SPEEDS = [0.1, 0.25, 0.5, 1, 2] as const;

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Largest i with t[i] <= x (0 if x is before the first sample). t must be ascending. */
export function indexAt(t: number[], x: number): number {
  if (!t.length || x <= t[0]) return 0;
  if (x >= t[t.length - 1]) return t.length - 1;
  let lo = 0;
  let hi = t.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= x) lo = mid;
    else hi = mid;
  }
  return lo;
}

function lerp(a: number, b: number, f: number) {
  return a + (b - a) * f;
}

/** Fraction of the way from sample i to i+1 at time x. */
function frac(t: number[], i: number, x: number) {
  if (i >= t.length - 1) return 0;
  const span = t[i + 1] - t[i];
  return span > 0 ? clamp((x - t[i]) / span, 0, 1) : 0;
}

export function poseAt(data: ReplayData, x: number): Pose {
  const i = indexAt(data.t, x);
  const a = data.poses[i];
  const b = data.poses[Math.min(i + 1, data.poses.length - 1)];
  const f = frac(data.t, i, x);
  return {
    t: x,
    x: lerp(a.x, b.x, f),
    y: lerp(a.y, b.y, f),
    heading_deg: lerp(a.heading_deg, b.heading_deg, f),
    roll_deg: lerp(a.roll_deg, b.roll_deg, f),
    pitch_deg: lerp(a.pitch_deg, b.pitch_deg, f),
    speed_kmh: lerp(a.speed_kmh, b.speed_kmh, f),
  };
}

export function valueAt(data: ReplayData, sensorId: string, x: number): SensorValue | undefined {
  const series = data.sensors[sensorId];
  if (!series) return undefined;
  const i = indexAt(data.t, x);
  const a = series[i];
  const b = series[Math.min(i + 1, series.length - 1)];
  if (typeof a === "number" && typeof b === "number") return lerp(a, b, frac(data.t, i, x));
  return a;
}

function markerOffset(markers: IncidentEvent[], type: string): number | undefined {
  return markers.find((m) => m.type === type)?.timestamp_offset_ms;
}

/** End of the "event" phase: vehicle at rest, else 1 s after event zero. */
export function eventEnd(markers: IncidentEvent[]): number {
  const rest = markerOffset(markers, "vehicle_at_rest");
  return rest !== undefined ? rest / 1000 : 1;
}

export function phaseAt(markers: IncidentEvent[], x: number): ReplayPhase {
  if (x < 0) return "pre_event";
  return x < eventEnd(markers) ? "event" : "post_event";
}

/** Where the phase buttons jump to (the event phase starts just before t = 0). */
export function phaseStart(phase: ReplayPhase, markers: IncidentEvent[], tMin: number): number {
  if (phase === "pre_event") return tMin;
  if (phase === "event") return -0.25;
  return eventEnd(markers);
}

/** Latest marker at or before x. */
export function currentMarker(markers: IncidentEvent[], x: number): IncidentEvent | undefined {
  let found: IncidentEvent | undefined;
  for (const m of markers) {
    if (m.timestamp_offset_ms / 1000 <= x + 1e-9) found = m;
    else break;
  }
  return found;
}

export function nextMarker(markers: IncidentEvent[], x: number): IncidentEvent | undefined {
  return markers.find((m) => m.timestamp_offset_ms / 1000 > x + 1e-6);
}

export function prevMarker(markers: IncidentEvent[], x: number): IncidentEvent | undefined {
  let found: IncidentEvent | undefined;
  for (const m of markers) {
    if (m.timestamp_offset_ms / 1000 < x - 1e-6) found = m;
    else break;
  }
  return found;
}

/** Advance the replay clock by wall time × speed; stops at the end. */
export function advance(
  x: number,
  wallDt: number,
  speed: number,
  tMin: number,
  tMax: number,
): { t: number; ended: boolean } {
  const t = clamp(x + wallDt * speed, tMin, tMax);
  return { t, ended: t >= tMax };
}

/** Damage becomes visible once the replay passes the time it was applied. */
export function damageVisible(data: ReplayData, x: number): boolean {
  return x * 1000 >= data.damage_applied_offset_ms;
}
