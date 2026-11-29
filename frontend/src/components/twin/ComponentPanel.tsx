"use client";

import { useMemo } from "react";
import { anomaliesFor, healthFor, isOpen, useApp } from "@/lib/store";
import { AnomalyStatusBadge, SeverityBadge, humanType } from "@/components/health/Badges";
import { formatSimTime } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SimBadge } from "@/components/ui/SimBadge";
import { EmptyState, Field } from "@/components/ui/Card";
import { SENSOR_STATUS_META, STATUS_META } from "@/lib/status";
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
              Configured baseline minus penalties for open anomalies (prototype rule, simulated data).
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
        <EmptyState title="No historical data yet" hint="Health history: Milestone 4" />
      </Section>

      <Section title="Maintenance">
        {assessment?.recommendation ? (
          <p className="rounded bg-surface-elevated/60 px-2 py-1.5 text-[12px]">
            {assessment.recommendation}
            <span className="mt-1 block text-[11px] text-fg-3">
              From open anomalies. Forecasts arrive in Milestone 4.
            </span>
          </p>
        ) : (
          <EmptyState title="No maintenance recommendations" hint="Predictive maintenance: Milestone 4" />
        )}
      </Section>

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
