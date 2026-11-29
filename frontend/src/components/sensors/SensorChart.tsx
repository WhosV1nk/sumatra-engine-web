"use client";

import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApp, type Point } from "@/lib/store";
import { formatSimTime, formatValue } from "@/lib/format";

const EMPTY: Point[] = [];

/** Historical chart for one sensor over the last `windowS` simulated seconds. */
export function SensorChart({
  sensorId,
  unit,
  windowS,
}: {
  sensorId: string;
  unit: string;
  windowS: number;
}) {
  const series = useApp((s) => s.series[sensorId] ?? EMPTY);
  const simTime = useApp((s) => s.simTime);

  const data = useMemo(() => {
    const cutoff = simTime - windowS;
    return series.filter((p) => p.t >= cutoff);
  }, [series, simTime, windowS]);

  const x0 = Math.max(0, simTime - windowS);
  const x1 = Math.max(windowS, simTime);

  if (!data.length) {
    return (
      <div className="flex h-full items-center justify-center text-[13px] text-fg-3">
        No samples yet. Start the simulation to stream readings.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
        <CartesianGrid stroke="#1f242c" vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          domain={[x0, x1]}
          allowDataOverflow
          tickFormatter={(t: number) => formatSimTime(t)}
          stroke="#5d6570"
          tick={{ fontSize: 11, fontFamily: "var(--font-jetbrains)" }}
          tickLine={false}
          axisLine={{ stroke: "#252a33" }}
          minTickGap={40}
        />
        <YAxis
          dataKey="v"
          domain={["auto", "auto"]}
          width={56}
          stroke="#5d6570"
          tick={{ fontSize: 11, fontFamily: "var(--font-jetbrains)" }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => formatValue(v)}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ stroke: "#7aa2c8", strokeOpacity: 0.4 }}
          contentStyle={{
            background: "#1b1f26",
            border: "1px solid #333a45",
            borderRadius: 6,
            fontSize: 12,
            fontFamily: "var(--font-jetbrains)",
          }}
          labelStyle={{ color: "#8b939e" }}
          labelFormatter={(t) => `t = ${formatSimTime(Number(t))}`}
          formatter={(v) => [`${formatValue(Number(v))} ${unit}`, "value"]}
        />
        <Line
          type="linear"
          dataKey="v"
          stroke="#7aa2c8"
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Tiny inline trend for sensor lists. */
export function Sparkline({ sensorId, windowS = 30 }: { sensorId: string; windowS?: number }) {
  const series = useApp((s) => s.series[sensorId] ?? EMPTY);
  const simTime = useApp((s) => s.simTime);
  const path = useMemo(() => {
    const pts = series.filter((p) => p.t >= simTime - windowS);
    if (pts.length < 2) return "";
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
    const span = hi - lo || 1;
    const t0 = simTime - windowS;
    return pts
      .map(
        (p, i) =>
          `${i ? "L" : "M"}${(((p.t - t0) / windowS) * 60).toFixed(1)},${(14 - ((p.v - lo) / span) * 12).toFixed(1)}`,
      )
      .join("");
  }, [series, simTime, windowS]);
  return (
    <svg viewBox="0 0 60 16" className="h-4 w-14" aria-hidden>
      {path && <path d={path} fill="none" stroke="#7aa2c8" strokeWidth="1" strokeOpacity="0.8" />}
    </svg>
  );
}
