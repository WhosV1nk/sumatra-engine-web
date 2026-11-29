"use client";

import { healthFor, useApp } from "@/lib/store";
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
              <Field label="Confidence">
                {assessment.confidence == null ? (
                  <span className="text-fg-3">Not applicable</span>
                ) : (
                  <span className="num">{Math.round(assessment.confidence * 100)}%</span>
                )}
              </Field>
              <Field label="Assessed">
                <span className="num text-[12px]">{new Date(assessment.timestamp).toLocaleTimeString()}</span>
              </Field>
              <Field label="Source">
                <SimBadge label={assessment.source} />
              </Field>
            </dl>
            <p className="mt-2 text-[11px] leading-relaxed text-fg-3">
              Seeded baseline value. The rule-based health engine replaces it in Milestone 3.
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
        <EmptyState title="No anomalies detected" hint="Anomaly detection: Milestone 3" />
      </Section>

      <Section title="History">
        <EmptyState title="No historical data yet" hint="Health history: Milestone 4" />
      </Section>

      <Section title="Maintenance">
        <EmptyState title="No maintenance recommendations" hint="Predictive maintenance: Milestone 4" />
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
