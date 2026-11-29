"use client";

import { useEffect, useMemo, useState } from "react";
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { useApp } from "@/lib/store";
import { formatSimTime } from "@/lib/format";
import { RISK_META } from "@/lib/status";
import { EmptyState } from "@/components/ui/Card";
import { SimBadge } from "@/components/ui/SimBadge";
import { SimControls } from "@/components/sensors/SimControls";
import { IndicatorCard } from "@/components/maintenance/IndicatorCard";
import { RecommendationCard } from "@/components/maintenance/RecommendationCard";
import { RiskBadge } from "@/components/maintenance/Badges";
import type { HealthHistory, IndicatorForecast, IndicatorTrend, RiskLevel } from "@/lib/types";

const RISK_RANK: Record<RiskLevel, number> = { exceeded: 0, high: 1, medium: 2, low: 3, none: 4 };
const POLL_MS = 2000;

interface Detail {
  componentId: string;
  trends: IndicatorTrend[];
  forecasts: IndicatorForecast[];
  history: HealthHistory;
}

/** Poll forecasts for the selected component while the page is open. */
function useComponentDetail(componentId: string | null) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const simStatus = useApp((s) => s.sim?.status);
  const resetMarker = useApp((s) => (s.sim?.sim_time === 0 ? s.sim?.status : "run"));

  useEffect(() => {
    if (!componentId) return;
    let alive = true;
    const load = async () => {
      try {
        const [trends, forecasts, history] = await Promise.all([
          api.trend(componentId),
          api.forecast(componentId),
          api.healthHistory(componentId),
        ]);
        if (alive) {
          setDetail({ componentId, trends, forecasts, history });
          setError(null);
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void load();
    const id = simStatus === "running" ? setInterval(load, POLL_MS) : null;
    return () => {
      alive = false;
      if (id) clearInterval(id);
    };
  }, [componentId, simStatus, resetMarker]);

  return { detail: detail?.componentId === componentId ? detail : null, error };
}

function HealthHistoryChart({ history }: { history: HealthHistory }) {
  if (!history.samples.length) {
    return <p className="py-6 text-center text-[12px] text-fg-3">No health history yet.</p>;
  }
  return (
    <div className="h-32">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={history.samples} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
          <XAxis
            dataKey="t"
            type="number"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => formatSimTime(t)}
            stroke="#5d6570"
            tick={{ fontSize: 10 }}
            tickLine={false}
            minTickGap={36}
          />
          <YAxis
            domain={[0, 100]}
            width={32}
            stroke="#5d6570"
            tick={{ fontSize: 10 }}
            tickLine={false}
            axisLine={false}
          />
          {[90, 75, 50].map((y) => (
            <ReferenceLine key={y} y={y} stroke="#252a33" strokeDasharray="2 3" />
          ))}
          <Tooltip
            isAnimationActive={false}
            contentStyle={{
              background: "#1b1f26",
              border: "1px solid #333a45",
              borderRadius: 6,
              fontSize: 11,
            }}
            labelFormatter={(t) => `t = ${formatSimTime(Number(t))}`}
          />
          <Line
            type="stepAfter"
            dataKey="health_value"
            name="health"
            stroke="#7aa2c8"
            strokeWidth={1.4}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function MaintenancePage() {
  const { load, maintenance, components, selectedComponentId, selectComponent } = useApp();
  const [recFilter, setRecFilter] = useState<"open" | "all">("open");

  const indicatorComponents = useMemo(() => {
    const risks = maintenance?.component_risks ?? {};
    return [...components].sort(
      (a, b) =>
        RISK_RANK[risks[a.component_id] ?? "none"] - RISK_RANK[risks[b.component_id] ?? "none"] ||
        a.name.localeCompare(b.name),
    );
  }, [components, maintenance]);

  // default selection: the riskiest component that has indicators
  const fallback =
    indicatorComponents.find((c) => (maintenance?.component_risks[c.component_id] ?? "none") !== "none")
      ?.component_id ?? "powertrain.engine";
  const selected = selectedComponentId ?? fallback;
  const { detail, error } = useComponentDetail(load === "ready" ? selected : null);
  const comp = components.find((c) => c.component_id === selected);

  const recs = (maintenance?.recommendations ?? []).filter((r) => recFilter === "all" || r.status === "open");
  const openCount = (maintenance?.recommendations ?? []).filter((r) => r.status === "open").length;

  if (load === "error") {
    return (
      <div className="p-8">
        <EmptyState title="Maintenance data unavailable" hint="The API is not reachable." />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[15px] font-semibold">Predictive maintenance</h1>
          <p className="text-[11px] text-fg-3">{maintenance?.disclaimer}</p>
        </div>
        <SimControls />
        <SimBadge label="Forecasts are illustrative" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)_340px]">
        {/* component risk list */}
        <aside className="rounded-lg border border-line bg-surface">
          <h2 className="border-b border-line px-4 py-2.5 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
            Component risk
          </h2>
          <ul className="p-2">
            {indicatorComponents.map((c) => {
              const risk = maintenance?.component_risks[c.component_id] ?? "none";
              const active = c.component_id === selected;
              return (
                <li key={c.component_id}>
                  <button
                    onClick={() => selectComponent(c.component_id)}
                    aria-pressed={active}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] ${
                      active
                        ? "bg-surface-elevated text-fg"
                        : "text-fg-2 hover:bg-surface-elevated/50 hover:text-fg"
                    }`}
                  >
                    <span
                      className="text-[9px]"
                      style={{ color: RISK_META[risk].hex }}
                      aria-label={RISK_META[risk].label}
                    >
                      {RISK_META[risk].glyph}
                    </span>
                    <span className="flex-1 truncate">{c.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* selected component detail */}
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-medium">{comp?.name ?? selected}</h2>
            <RiskBadge risk={maintenance?.component_risks[selected] ?? "none"} />
            {error && <span className="text-[12px] text-critical">{error}</span>}
          </div>

          {!detail ? (
            <div className="h-56 animate-pulse rounded-lg bg-surface" />
          ) : detail.trends.length === 0 ? (
            <EmptyState
              title="No degradation indicators for this component"
              hint="V1 forecasts engine temperature, battery voltage and temperature, and suspension vibration."
            />
          ) : (
            detail.trends.map((tr) => {
              const fc = detail.forecasts.find((f) => f.indicator_id === tr.indicator_id);
              return fc ? <IndicatorCard key={tr.indicator_id} trend={tr} forecast={fc} /> : null;
            })
          )}

          <section className="rounded-lg border border-line bg-surface">
            <h3 className="border-b border-line px-4 py-2.5 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
              Health history
            </h3>
            <div className="p-3">{detail ? <HealthHistoryChart history={detail.history} /> : null}</div>
          </section>
        </div>

        {/* recommendations */}
        <aside className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
              Recommendations · {openCount} open
            </h2>
            <div className="flex rounded-md border border-line p-0.5">
              {(["open", "all"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setRecFilter(f)}
                  aria-pressed={recFilter === f}
                  className={`rounded px-2 py-0.5 text-[11px] capitalize ${
                    recFilter === f ? "bg-surface-elevated text-fg" : "text-fg-3 hover:text-fg"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          {recs.length ? (
            recs.map((r) => <RecommendationCard key={r.recommendation_id} rec={r} />)
          ) : (
            <EmptyState
              title="No maintenance recommendations"
              hint="Recommendations appear when a trend is projected to reach its limit within 5 simulated minutes."
            />
          )}
        </aside>
      </div>
    </div>
  );
}
