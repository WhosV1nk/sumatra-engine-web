"use client";

import { memo, useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useReplay } from "@/lib/replayStore";
import { valueAt } from "@/lib/replay";
import { formatValue } from "@/lib/format";
import type { CrashScenarioType, IncidentEvent, ReplayData } from "@/lib/types";

const CHOICES: { id: string; label: string }[] = [
  { id: "sensor.accel.x", label: "Accel X" },
  { id: "sensor.accel.y", label: "Accel Y" },
  { id: "sensor.accel.z", label: "Accel Z" },
  { id: "sensor.gyro.x", label: "Roll rate" },
  { id: "sensor.gyro.z", label: "Yaw rate" },
  { id: "sensor.vehicle_speed", label: "Speed" },
  { id: "sensor.wheel_speed.fl", label: "Wheel FL" },
  { id: "sensor.brake_input", label: "Brake" },
  { id: "sensor.steering_input", label: "Steering" },
  { id: "sensor.battery_voltage", label: "Battery V" },
];

export function defaultSensors(kind: CrashScenarioType): string[] {
  if (kind === "rollover") return ["sensor.gyro.x", "sensor.accel.y", "sensor.accel.z"];
  if (kind === "side_impact") return ["sensor.accel.y", "sensor.gyro.z", "sensor.vehicle_speed"];
  return ["sensor.accel.x", "sensor.vehicle_speed", "sensor.brake_input"];
}

type Window = "event" | "full";

/** One chart: the expensive part, memoised so only the cursor overlay re-renders. */
const SeriesChart = memo(function SeriesChart({
  data,
  sensorId,
  label,
  win,
  markers,
  onSeek,
}: {
  data: ReplayData;
  sensorId: string;
  label: string;
  win: [number, number];
  markers: IncidentEvent[];
  onSeek: (t: number) => void;
}) {
  const rows = useMemo(() => {
    const vals = data.sensors[sensorId] ?? [];
    const out: { t: number; v: number }[] = [];
    data.t.forEach((t, i) => {
      const v = vals[i];
      if (t >= win[0] && t <= win[1] && typeof v === "number") out.push({ t, v });
    });
    return out;
  }, [data, sensorId, win]);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart
        data={rows}
        margin={{ top: 4, right: 12, bottom: 0, left: 0 }}
        onClick={(e) => {
          const x = Number(e?.activeLabel);
          if (Number.isFinite(x)) onSeek(x);
        }}
      >
        <CartesianGrid stroke="#1f242c" vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          domain={win}
          allowDataOverflow
          tickFormatter={(t: number) => `${Math.round(t * 1000)} ms`}
          stroke="#5d6570"
          tick={{ fontSize: 10 }}
          tickLine={false}
          minTickGap={40}
        />
        <YAxis
          width={48}
          stroke="#5d6570"
          tick={{ fontSize: 10 }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => formatValue(v)}
          domain={["auto", "auto"]}
        />
        {markers.map((m) => (
          <ReferenceLine
            key={m.event_id}
            x={m.timestamp_offset_ms / 1000}
            stroke={m.timestamp_offset_ms === 0 ? "#e5534b" : "#333a45"}
            strokeDasharray="3 3"
          />
        ))}
        <Tooltip
          isAnimationActive={false}
          contentStyle={{ background: "#1b1f26", border: "1px solid #333a45", borderRadius: 6, fontSize: 11 }}
          labelFormatter={(t) => `${Math.round(Number(t) * 1000)} ms`}
          formatter={(v) => [`${formatValue(Number(v))} ${data.units[sensorId] ?? ""}`, label]}
        />
        <Line dataKey="v" stroke="#7aa2c8" strokeWidth={1.3} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
});

/** Cursor drawn as an absolutely positioned line over the memoised chart. */
function Cursor({ win }: { win: [number, number] }) {
  const cursor = useReplay((s) => s.cursor);
  if (cursor < win[0] || cursor > win[1]) return null;
  // plot area: 48 px y-axis on the left, 12 px right margin
  const f = (cursor - win[0]) / (win[1] - win[0]);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-1 bottom-6 w-px bg-attention"
      style={{ left: `calc(48px + (100% - 60px) * ${f})` }}
    />
  );
}

function Readout({ data, sensorId }: { data: ReplayData; sensorId: string }) {
  const cursor = useReplay((s) => s.cursor);
  const v = valueAt(data, sensorId, cursor);
  return (
    <span className="num text-[12px] text-fg">
      {typeof v === "number" ? formatValue(v) : "—"} <span className="text-fg-3">{data.units[sensorId]}</span>
    </span>
  );
}

/** PRD §5.9: sensor graphs share the replay's event-relative clock. */
export function SyncedCharts({ data, kind }: { data: ReplayData; kind: CrashScenarioType }) {
  const [selected, setSelected] = useState<string[]>(() => defaultSensors(kind));
  const [win, setWin] = useState<Window>("event");
  const seek = useReplay((s) => s.seek);
  const pause = useReplay((s) => s.pause);
  const range = useMemo<[number, number]>(() => {
    const lo = data.t[0];
    const hi = data.t[data.t.length - 1];
    if (win === "full") return [lo, hi];
    const rest = data.markers.find((m) => m.type === "vehicle_at_rest")?.timestamp_offset_ms;
    const end = Math.min(hi, Math.max(1.5, (rest ?? 1000) / 1000 + 0.5));
    return [Math.max(lo, -1), end];
  }, [data, win]);
  const onSeek = useMemo(
    () => (t: number) => {
      pause();
      seek(t);
    },
    [pause, seek],
  );

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));

  return (
    <section className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <h2 className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">Sensor timeline</h2>
        <div className="flex flex-wrap gap-1">
          {CHOICES.map((c) => (
            <button
              key={c.id}
              onClick={() => toggle(c.id)}
              aria-pressed={selected.includes(c.id)}
              className={`rounded border px-1.5 py-px text-[11px] ${
                selected.includes(c.id)
                  ? "border-accent/50 bg-accent/10 text-accent"
                  : "border-line text-fg-3 hover:text-fg"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex rounded-md border border-line p-0.5">
          {(["event", "full"] as const).map((w) => (
            <button
              key={w}
              onClick={() => setWin(w)}
              aria-pressed={win === w}
              className={`rounded px-2 py-0.5 text-[11px] ${win === w ? "bg-surface-elevated text-fg" : "text-fg-3"}`}
            >
              {w === "event" ? "Event window" : "Full"}
            </button>
          ))}
        </div>
      </header>
      <div className="space-y-1 p-3">
        {selected.length === 0 && (
          <p className="py-4 text-center text-[12px] text-fg-3">Select up to 4 signals.</p>
        )}
        {selected.map((id) => {
          const label = CHOICES.find((c) => c.id === id)?.label ?? id;
          return (
            <div key={id}>
              <div className="flex items-center justify-between px-1 text-[11px]">
                <span className="text-fg-2">{label}</span>
                <Readout data={data} sensorId={id} />
              </div>
              <div className="relative h-28 cursor-crosshair">
                <SeriesChart
                  data={data}
                  sensorId={id}
                  label={label}
                  win={range}
                  markers={data.markers}
                  onSeek={onSeek}
                />
                <Cursor win={range} />
              </div>
            </div>
          );
        })}
        <p className="px-1 text-[11px] text-fg-3">
          Click a chart to move the replay there. Charts, twin and markers share one event-relative clock (t =
          0 at detection).
        </p>
      </div>
    </section>
  );
}
