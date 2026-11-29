"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { RiskBadge } from "@/components/maintenance/Badges";
import type { HealthHistory } from "@/lib/types";
import { anomaliesFor, healthFor, isOpen, useApp } from "@/lib/store";
import { AnomalyStatusBadge, SeverityBadge, humanType } from "@/components/health/Badges";
import { formatSimTime } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SimBadge } from "@/components/ui/SimBadge";
import { EmptyState, Field } from "@/components/ui/Card";
import { DAMAGE_META, SENSOR_STATUS_META, STATUS_META } from "@/lib/status";
import { formatValue } from "@/lib/format";
import { useRouter } from "next/navigation";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line px-4 py-3">
      <h3 className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** PRD §5.2 component selection behaviour, steps 1–8. */
export function ComponentPanel() {
  const selectedId = useApp((s) => s.selectedComponentId);
  const comp = useApp((s) => s.components.find((c) => c.component_id === selectedId));
  const assessment = useApp((s) => (selectedId ? healthFor(s, selectedId) : undefined));
  const sensors = useApp((s) => s.sensors);
  const select = useApp((s) => s.selectComponent);
  const selectSensor = useApp((s) => s.selectSensor);
  const latest = useApp((s) => s.latest);
  const sensorStatus = useApp((s) => s.sensorStatus);
  const router = useRouter();
  const anomalyMap = useApp((s) => s.anomalies);
  // derive outside the selector: zustand v5 selectors must return stable references
  const anomalies = useMemo(
    () => (selectedId ? anomaliesFor({ anomalies: anomalyMap }, selectedId) : []),
    [anomalyMap, selectedId],
  );
  const selectAnomaly = useApp((s) => s.selectAnomaly);
  const maintenance = useApp((s) => s.maintenance);
  const activeIncident = useApp((s) => s.activeIncident);
  const simStatus = useApp((s) => s.sim?.status);
  const history = useHealthHistory(selectedId, simStatus === "running");

  if (!comp) {
    return (
      <div className="p-4">
        <EmptyState
          title="No component selected"
          hint="Click a part of the vehicle, or pick one from the list."
        />
      </div>
    );
  }

  const related = sensors.filter((s) => comp.sensor_ids.includes(s.sensor_id));
  const status = assessment?.status ?? "unknown";

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-4 pb-3">
        <button
          onClick={() => select(null)}
          className="mb-3 flex items-center gap-1 text-[12px] text-fg-3 hover:text-fg"
        >
          <span aria-hidden>←</span> Full vehicle
        </button>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{comp.name}</h2>
            <p className="num mt-0.5 text-[11px] text-fg-3">{comp.component_id}</p>
          </div>
          <StatusBadge status={status} size="md" />
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-fg-2">{comp.description}</p>
      </header>

      <Section title="Current assessment">
        {assessment ? (
          <>
            <div className="mb-2 flex items-end gap-2">
              <span
                className="num text-3xl leading-none font-medium"
                style={{ color: STATUS_META[status].hex }}
              >
                {assessment.health_value}
              </span>
              <span className="pb-0.5 text-[12px] text-fg-3">/ 100 health</span>
            </div>
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-surface-elevated">
              <div
                className="h-full rounded-full"
                style={{ width: `${assessment.health_value}%`, background: STATUS_META[status].hex }}
              />
            </div>
            <dl>
              <Field label="Method">
                <span className="num text-[12px]">{assessment.method}</span>
              </Field>
              {assessment.baseline_value !== null &&
                assessment.baseline_value !== assessment.health_value && (
                  <Field label="Baseline">
                    <span className="num">
                      {assessment.baseline_value}{" "}
                      <span className="text-critical">
                        ({(assessment.health_value - assessment.baseline_value).toFixed(0)})
                      </span>
                    </span>
                  </Field>
                )}
              <Field label="Confidence">
                {assessment.confidence == null ? (
                  <span className="text-fg-3">Not applicable</span>
                ) : (
                  <span className="num" title="Data coverage of this component's sensors">
                    {Math.round(assessment.confidence * 100)}%
                  </span>
                )}
              </Field>
              <Field label="Data quality">{assessment.data_quality.replace("_", " ")}</Field>
              <Field label="Assessed">
                <span className="num text-[12px]">{new Date(assessment.timestamp).toLocaleTimeString()}</span>
              </Field>
              <Field label="Source">
                <SimBadge label={assessment.source} />
              </Field>
            </dl>
            <p className="mt-2 text-[11px] leading-relaxed text-fg-3">
              Configured baseline minus penalties for open anomalies and estimated collision damage (prototype
              rule, simulated data).
            </p>
          </>
        ) : (
          <EmptyState title="Assessment unavailable" />
        )}
      </Section>

      <Section title={`Sensor evidence · ${related.length}`}>
        {related.length ? (
          <ul className="space-y-1">
            {related.map((s) => {
              const st = sensorStatus[s.sensor_id] ?? "offline";
              return (
                <li key={s.sensor_id}>
                  <button
                    onClick={() => {
                      selectSensor(s.sensor_id);
                      router.push("/sensors");
                    }}
                    title="Open in sensor monitoring"
                    className="flex w-full items-center justify-between gap-2 rounded bg-surface-elevated/60 px-2 py-1.5 text-left text-[12px] hover:bg-surface-elevated"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-fg">{s.name}</div>
                      <div className="num truncate text-[10px] text-fg-3">{s.sensor_id}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="num text-fg">
                        {formatValue(latest[s.sensor_id]?.value)} <span className="text-fg-3">{s.unit}</span>
                      </div>
                      <div className="text-[10px]" style={{ color: SENSOR_STATUS_META[st].hex }}>
                        {SENSOR_STATUS_META[st].label}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState title="No sensors mapped to this component" />
        )}
        <p className="mt-2 text-[11px] text-fg-3">
          Live simulated readings. Select a sensor to open its history.
        </p>
      </Section>

      <Section title="Anomalies">
        {anomalies.length ? (
          <ul className="space-y-1">
            {anomalies.slice(0, 6).map((a) => (
              <li key={a.anomaly_id}>
                <button
                  onClick={() => {
                    selectAnomaly(a.anomaly_id);
                    router.push("/health");
                  }}
                  className={`flex w-full flex-col gap-1 rounded px-2 py-1.5 text-left text-[12px] hover:bg-surface-elevated ${
                    isOpen(a) ? "bg-surface-elevated/60" : "opacity-70"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <SeverityBadge severity={a.severity} />
                    <AnomalyStatusBadge status={a.status} />
                    <span className="num ml-auto text-[10px] text-fg-3">t {formatSimTime(a.t)}</span>
                  </div>
                  <span className="text-fg">{humanType(a.type)}</span>
                  <span className="text-[11px] text-fg-3">{a.description}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No anomalies detected" hint="Rules evaluate every simulated sample." />
        )}
      </Section>

      <Section title="History">
        {history && history.samples.length > 1 ? (
          <HistorySpark history={history} />
        ) : (
          <EmptyState title="No historical data yet" hint="Health is recorded every simulated second." />
        )}
      </Section>

      <Section title="Maintenance">
        <div className="mb-2 flex items-center gap-2 text-[12px]">
          <span className="text-fg-3">Forecast risk</span>
          <RiskBadge risk={maintenance?.component_risks[comp.component_id] ?? "none"} />
          <button
            onClick={() => router.push("/maintenance")}
            className="ml-auto text-[11px] text-accent hover:underline"
          >
            Forecasts →
          </button>
        </div>
        {(() => {
          const recs = (maintenance?.recommendations ?? []).filter(
            (r) => r.component_id === comp.component_id && r.status === "open",
          );
          if (!recs.length && !assessment?.recommendation)
            return <EmptyState title="No maintenance recommendations" />;
          return (
            <ul className="space-y-1">
              {recs.map((r) => (
                <li
                  key={r.recommendation_id}
                  className="rounded bg-surface-elevated/60 px-2 py-1.5 text-[12px]"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="num text-[10px] text-fg-3">{r.recommendation_id}</span>
                    <RiskBadge risk={r.risk} />
                  </div>
                  <p className="mt-1">{r.action}</p>
                  <p className="mt-0.5 text-[11px] text-fg-3">{r.reason}</p>
                </li>
              ))}
              {assessment?.recommendation && (
                <li className="rounded bg-surface-elevated/60 px-2 py-1.5 text-[12px]">
                  {assessment.recommendation}
                  <span className="mt-0.5 block text-[11px] text-fg-3">From open anomalies.</span>
                </li>
              )}
            </ul>
          );
        })()}
      </Section>

      {activeIncident && (
        <Section title={`Damage · ${activeIncident.incident_id}`}>
          {(() => {
            const d = activeIncident.damage.find((x) => x.component_id === comp.component_id);
            if (!d || d.category === "none")
              return <EmptyState title="No damage estimated" hint="Outside the modelled impact zone." />;
            return (
              <div className="rounded bg-surface-elevated/60 px-2 py-1.5 text-[12px]">
                <div className="flex items-center gap-2">
                  <span className="font-medium" style={{ color: DAMAGE_META[d.category].hex }}>
                    {DAMAGE_META[d.category].label}
                  </span>
                  <span className="text-[11px] text-fg-3">{d.zone} zone</span>
                  <span className="num ml-auto text-[11px] text-fg-3">
                    confidence {Math.round(d.confidence * 100)}%
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-fg-3">{d.explanation}</p>
              </div>
            );
          })()}
        </Section>
      )}

      <Section title="Mapping">
        <dl>
          <Field label="Category">{comp.category}</Field>
          <Field label="3D node">
            <span className="num text-[12px]">{comp.mapped_3d_node}</span>
          </Field>
          <Field label="Vehicle">
            <span className="num text-[12px]">{comp.vehicle_id}</span>
          </Field>
        </dl>
      </Section>
    </div>
  );
}

function useHealthHistory(componentId: string | null, running: boolean) {
  const [history, setHistory] = useState<HealthHistory | null>(null);
  useEffect(() => {
    if (!componentId) return;
    let alive = true;
    const load = () =>
      api
        .healthHistory(componentId, 300)
        .then((h) => alive && setHistory(h))
        .catch(() => undefined);
    void load();
    const id = running ? setInterval(load, 3000) : null;
    return () => {
      alive = false;
      if (id) clearInterval(id);
    };
  }, [componentId, running]);
  return history?.component_id === componentId ? history : null;
}

/** Last 5 simulated minutes of component health, as a step sparkline. */
function HistorySpark({ history }: { history: HealthHistory }) {
  const pts = history.samples;
  const t0 = pts[0].t;
  const span = Math.max(1, pts[pts.length - 1].t - t0);
  const d = pts
    .map((p, i) => {
      const x = ((p.t - t0) / span) * 280;
      const y = 44 - (p.health_value / 100) * 40;
      return `${i ? "H" + x.toFixed(1) + "V" : "M" + x.toFixed(1) + ","}${y.toFixed(1)}`;
    })
    .join("");
  const min = Math.min(...pts.map((p) => p.health_value));
  return (
    <div>
      <svg viewBox="0 0 280 48" className="h-12 w-full" aria-label="Health history">
        <line x1="0" x2="280" y1={44 - 0.9 * 40} y2={44 - 0.9 * 40} stroke="#252a33" strokeDasharray="2 3" />
        <path d={d} fill="none" stroke="#7aa2c8" strokeWidth="1.3" />
      </svg>
      <p className="num mt-1 text-[11px] text-fg-3">
        last {Math.round(span)} s · min {min} · now {pts[pts.length - 1].health_value}
      </p>
    </div>
  );
}
