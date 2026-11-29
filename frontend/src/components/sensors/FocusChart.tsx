"use client";

import { useEffect, useState } from "react";
import {
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { api } from "@/lib/api";
import type { Point } from "@/lib/store";
import { formatSimTime, formatValue } from "@/lib/format";

/**
 * Sensor history centred on a past moment (an event marker or anomaly onset).
 * Reads backend history (600 s retained) rather than the client's live buffer.
 */
export function FocusChart({
  sensorId,
  unit,
  t,
  windowS,
}: {
  sensorId: string;
  unit: string;
  t: number;
  windowS: number;
}) {
  const [state, setState] = useState<{ key: string; points: Point[] | null; error?: string }>({
    key: "",
    points: null,
  });
  const key = `${sensorId}@${t}`;
  const from = Math.max(0, t - windowS / 2);
  const to = t + windowS / 2;

  useEffect(() => {
    let alive = true;
    api
      .sensorHistory(sensorId, 600, 6000)
      .then((h) => {
        if (!alive) return;
        setState({
          key,
          points: h.samples.flatMap((s) => (typeof s.value === "number" ? [{ t: s.t, v: s.value }] : [])),
        });
      })
      .catch((e: unknown) => alive && setState({ key, points: [], error: String(e) }));
    return () => {
      alive = false;
    };
  }, [sensorId, key]);

  const loading = state.key !== key || state.points === null;
  const data = (state.points ?? []).filter((p) => p.t >= from && p.t <= to);

  if (loading) return <div className="h-full animate-pulse rounded bg-surface-elevated" />;
  if (!data.length)
    return (
      <div className="flex h-full items-center justify-center text-center text-[13px] text-fg-3">
        No valid samples around t {formatSimTime(t)}. The window may be older than the 600 s history, or the
        signal was missing.
      </div>
    );

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
        <CartesianGrid stroke="#1f242c" vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          domain={[from, to]}
          allowDataOverflow
          tickFormatter={(x: number) => formatSimTime(x)}
          stroke="#5d6570"
          tick={{ fontSize: 11, fontFamily: "var(--font-jetbrains)" }}
          tickLine={false}
          minTickGap={40}
        />
        <YAxis
          domain={["auto", "auto"]}
          width={56}
          stroke="#5d6570"
          tick={{ fontSize: 11, fontFamily: "var(--font-jetbrains)" }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => formatValue(v)}
        />
        <ReferenceLine
          x={t}
          stroke="#e0823d"
          strokeDasharray="4 3"
          label={{ value: "event", fill: "#e0823d", fontSize: 10, position: "insideTopRight" }}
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
          labelFormatter={(x) => `t = ${formatSimTime(Number(x))}`}
          formatter={(v) => [`${formatValue(Number(v))} ${unit}`, "value"]}
        />
        <Line dataKey="v" stroke="#7aa2c8" strokeWidth={1.5} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
