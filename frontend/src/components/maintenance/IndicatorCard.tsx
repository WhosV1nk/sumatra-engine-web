"use client";

import { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatSimTime, formatValue } from "@/lib/format";
import { formatEta } from "@/lib/status";
import type { IndicatorForecast, IndicatorTrend } from "@/lib/types";
import { RiskBadge, TrendStateLabel } from "./Badges";

type Row = { t: number; observed?: number; fit?: number; forecast?: number; band?: [number, number] };

/**
 * One degradation indicator: observed history (1 s averages), the robust trend
 * fit over the analysis window, and the projected forecast with its band.
 * Forecast and observed data are visually distinct, as required by PRD §5.6.
 */
export function IndicatorCard({ trend, forecast }: { trend: IndicatorTrend; forecast: IndicatorForecast }) {
  const [showAssumptions, setShowAssumptions] = useState(false);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = trend.samples.map((p) => ({ t: p.t, observed: p.v }));
    const fit = trend.fit;
    if (fit) {
      for (const t of [fit.window_start_t, fit.window_end_t])
        out.push({ t, fit: fit.slope_per_s * t + fit.intercept });
    }
    for (const p of forecast.projection) out.push({ t: p.t, forecast: p.v, band: [p.lo, p.hi] });
    return out.sort((a, b) => a.t - b.t);
  }, [trend, forecast]);

  const lastT = trend.samples.at(-1)?.t ?? 0;
  const firstT = Math.max(0, lastT - 300);
  const endT = forecast.projection.at(-1)?.t ?? lastT;
  const values = rows.flatMap((r) =>
    [r.observed, r.fit, r.forecast].filter((v): v is number => v !== undefined),
  );
  const lo = Math.min(...values, forecast.limit);
  const hi = Math.max(...values, forecast.limit);
  const pad = (hi - lo) * 0.08 || 1;

  return (
    <section className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <h3 className="text-[13px] font-medium">{forecast.name}</h3>
        {forecast.state !== "exceeded" && <TrendStateLabel state={forecast.state} />}
        <RiskBadge risk={forecast.risk} />
        <span className="num ml-auto text-[11px] text-fg-3">
          limit {forecast.limit} {forecast.unit} ({forecast.direction})
        </span>
      </header>

      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="h-56">
          {trend.samples.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#1f242c" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={[firstT, Math.max(endT, lastT + 30)]}
                  allowDataOverflow
                  tickFormatter={(t: number) => formatSimTime(t)}
                  stroke="#5d6570"
                  tick={{ fontSize: 10 }}
                  tickLine={false}
                  minTickGap={36}
                />
                <YAxis
                  domain={[lo - pad, hi + pad]}
                  width={50}
                  stroke="#5d6570"
                  tick={{ fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) => formatValue(v)}
                />
                <Tooltip
                  isAnimationActive={false}
                  contentStyle={{
                    background: "#1b1f26",
                    border: "1px solid #333a45",
                    borderRadius: 6,
                    fontSize: 11,
                  }}
                  labelFormatter={(t) => `t = ${formatSimTime(Number(t))}`}
                  formatter={(v, name) =>
                    Array.isArray(v)
                      ? [`${formatValue(Number(v[0]))} – ${formatValue(Number(v[1]))}`, "band"]
                      : [`${formatValue(Number(v))} ${forecast.unit}`, String(name)]
                  }
                />
                <Legend wrapperStyle={{ fontSize: 10, color: "#8b939e" }} iconSize={8} />
                <ReferenceLine
                  y={forecast.limit}
                  stroke="#e5534b"
                  strokeDasharray="4 3"
                  label={{ value: "limit", fill: "#e5534b", fontSize: 10, position: "insideTopLeft" }}
                />
                <ReferenceLine x={lastT} stroke="#5d6570" strokeDasharray="2 3" />
                {forecast.crossing_t !== null && forecast.state === "trending" && (
                  <ReferenceLine
                    x={forecast.crossing_t}
                    stroke="#e0823d"
                    strokeDasharray="4 3"
                    label={{
                      value: "projected crossing",
                      fill: "#e0823d",
                      fontSize: 10,
                      position: "insideTopRight",
                    }}
                  />
                )}
                <Area
                  dataKey="band"
                  name="Forecast band"
                  stroke="none"
                  fill="#a78bdb"
                  fillOpacity={0.15}
                  isAnimationActive={false}
                  connectNulls
                />
                <Line
                  dataKey="observed"
                  name="Observed (1 s avg)"
                  stroke="#7aa2c8"
                  strokeWidth={1.4}
                  dot={false}
                  isAnimationActive={false}
                  connectNulls
                />
                <Line
                  dataKey="fit"
                  name="Trend fit"
                  stroke="#e6e8eb"
                  strokeWidth={1}
                  dot={false}
                  isAnimationActive={false}
                  connectNulls
                />
                <Line
                  dataKey="forecast"
                  name="Forecast (prototype)"
                  stroke="#a78bdb"
                  strokeWidth={1.4}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-[12px] text-fg-3">
              No samples yet. Start the simulation.
            </div>
          )}
        </div>

        <dl className="space-y-1.5 text-[12px]">
          <div className="flex justify-between">
            <dt className="text-fg-3">Current</dt>
            <dd className="num">
              {forecast.current !== null ? `${formatValue(forecast.current)} ${forecast.unit}` : "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-fg-3">Trend</dt>
            <dd className="num">
              {forecast.fit ? `${formatValue(forecast.fit.slope_per_s * 60)} ${forecast.unit}/min` : "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-fg-3">Time to limit</dt>
            <dd className="num">{forecast.state === "exceeded" ? "now" : formatEta(forecast.eta_s)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-fg-3">Range</dt>
            <dd className="num">
              {forecast.eta_s !== null && forecast.state === "trending"
                ? `${formatEta(forecast.eta_low_s)} – ${forecast.eta_high_s !== null ? formatEta(forecast.eta_high_s) : "beyond horizon"}`
                : "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-fg-3">Fit R² · n</dt>
            <dd className="num">
              {forecast.fit ? `${forecast.fit.r2.toFixed(2)} · ${forecast.fit.n}` : "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-fg-3">Confidence</dt>
            <dd className="num">{Math.round(forecast.confidence * 100)}%</dd>
          </div>
          <p className="pt-1 text-[11px] leading-relaxed text-fg-2">{forecast.explanation}</p>
          <button
            onClick={() => setShowAssumptions((v) => !v)}
            className="text-[11px] text-accent hover:underline"
            aria-expanded={showAssumptions}
          >
            {showAssumptions ? "Hide" : "Show"} assumptions
          </button>
          {showAssumptions && (
            <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-fg-3">
              {forecast.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </dl>
      </div>
    </section>
  );
}
