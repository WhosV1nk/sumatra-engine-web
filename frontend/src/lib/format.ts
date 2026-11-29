import type { SensorValue } from "./types";

export function formatValue(v: SensorValue | undefined): string {
  if (v === undefined || v === null) return "—";
  if (typeof v === "number") {
    const a = Math.abs(v);
    return a >= 100 ? v.toFixed(1) : a >= 10 ? v.toFixed(2) : v.toFixed(3);
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return v;
  if ("lat" in v && "lon" in v) return `${Number(v.lat).toFixed(5)}, ${Number(v.lon).toFixed(5)}`;
  const entries = Object.entries(v);
  const on = entries.filter(([, x]) => x === true || x === "occupied").length;
  return `${on}/${entries.length}`;
}

export function formatSimTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}

export function humanize(id: string): string {
  return id.replace(/_/g, " ");
}
