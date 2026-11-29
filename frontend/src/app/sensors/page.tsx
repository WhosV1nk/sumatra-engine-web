"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { SimBadge } from "@/components/ui/SimBadge";
import { EmptyState, Field } from "@/components/ui/Card";
import { SimControls } from "@/components/sensors/SimControls";
import { SensorChart, Sparkline } from "@/components/sensors/SensorChart";
import { FocusChart } from "@/components/sensors/FocusChart";
import { SEVERITY_META } from "@/lib/status";
import { SENSOR_STATUS_META } from "@/lib/status";
import { formatSimTime, formatValue, humanize } from "@/lib/format";
import { useApp } from "@/lib/store";
import type { Sensor, SensorValue } from "@/lib/types";

const WINDOWS = [30, 60, 120];

function StatusDot({ status }: { status: keyof typeof SENSOR_STATUS_META }) {
  const m = SENSOR_STATUS_META[status];
  return (
    <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: m.hex }}>
      <span aria-hidden className="text-[9px]">
        {m.glyph}
      </span>
      {m.label}
    </span>
  );
}

function StructuredValue({ value }: { value: SensorValue | undefined }) {
  if (value === undefined || value === null || typeof value !== "object") {
    return <p className="num text-2xl">{formatValue(value)}</p>;
  }
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-[13px]">
      {Object.entries(value).map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 border-b border-line/50 py-1">
          <dt className="text-fg-3">{humanize(k)}</dt>
          <dd className="num">{typeof v === "number" ? v.toFixed(6) : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

function SystemStrip() {
  const sim = useApp((s) => s.sim);
  const live = useApp((s) => s.live);
  const statuses = useApp((s) => s.sensorStatus);
  const sensors = useApp((s) => s.sensors);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    Object.values(statuses).forEach((st) => (c[st] = (c[st] ?? 0) + 1));
    return c;
  }, [statuses]);

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-surface px-4 py-3">
      <div>
        <h1 className="text-[15px] font-semibold">Sensor monitoring</h1>
        <p className="num text-[11px] text-fg-3">
          {sim ? `${sim.scenario_id} · sim v${sim.simulation_version} · dt ${sim.dt}s` : "—"}
        </p>
      </div>
      <div className="flex items-center gap-4 text-[12px]">
        <span className="flex items-center gap-1.5">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              live === "open" ? "bg-normal" : live === "connecting" ? "bg-attention" : "bg-critical"
            }`}
          />
          <span className="text-fg-2">
            Stream {live === "open" ? "connected" : live === "connecting" ? "connecting…" : "disconnected"}
          </span>
        </span>
        <span className="text-fg-3">
          Sim <span className="text-fg capitalize">{sim?.status ?? "—"}</span>
        </span>
        <span className="text-fg-3">
          Sensors{" "}
          <span className="num text-fg">
            {counts.simulated ?? 0}/{sensors.length}
          </span>{" "}
          reporting
        </span>
        {(counts.offline ?? 0) > 0 && <StatusDot status="offline" />}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-3">
        <SimControls />
        <SimBadge />
      </div>
    </div>
  );
}

function SensorList({ list, grouped }: { list: Sensor[]; grouped: [string, Sensor[]][] }) {
  const selected = useApp((s) => s.selectedSensorId);
  const select = useApp((s) => s.selectSensor);
  const latest = useApp((s) => s.latest);
  const statuses = useApp((s) => s.sensorStatus);

  if (!list.length) return <p className="p-4 text-[12px] text-fg-3">No sensors match.</p>;
  return (
    <div className="p-2">
      {grouped.map(([cat, items]) => (
        <div key={cat} className="mb-2">
          <p className="px-2 py-1 text-[10px] font-semibold tracking-[0.14em] text-fg-3 uppercase">
            {humanize(cat)}
          </p>
          <ul className="space-y-px">
            {items.map((s) => {
              const active = s.sensor_id === selected;
              const st = statuses[s.sensor_id] ?? "offline";
              return (
                <li key={s.sensor_id}>
                  <button
                    onClick={() => select(s.sensor_id)}
                    aria-label={`${s.name}: ${formatValue(latest[s.sensor_id]?.value)} ${s.unit}, ${SENSOR_STATUS_META[st].label}`}
                    aria-pressed={active}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] ${
                      active
                        ? "bg-surface-elevated text-fg"
                        : "text-fg-2 hover:bg-surface-elevated/50 hover:text-fg"
                    }`}
                  >
                    <span
                      className="text-[8px]"
                      style={{ color: SENSOR_STATUS_META[st].hex }}
                      aria-label={SENSOR_STATUS_META[st].label}
                    >
                      {SENSOR_STATUS_META[st].glyph}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <Sparkline sensorId={s.sensor_id} />
                    <span className="num w-16 text-right text-[11px] text-fg">
                      {formatValue(latest[s.sensor_id]?.value)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function SensorDetail({ sensor }: { sensor: Sensor }) {
  const router = useRouter();
  const latest = useApp((s) => s.latest[sensor.sensor_id]);
  const status = useApp((s) => s.sensorStatus[sensor.sensor_id] ?? "offline");
  const sim = useApp((s) => s.sim);
  const components = useApp((s) => s.components);
  const selectComponent = useApp((s) => s.selectComponent);
  const wall =
    latest && sim?.sim_epoch ? new Date(new Date(sim.sim_epoch).getTime() + latest.t * 1000) : null;

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-4 pb-3">
        <h2 className="text-base font-semibold">{sensor.name}</h2>
        <p className="num mt-0.5 text-[11px] text-fg-3">{sensor.sensor_id}</p>
        <div className="mt-3 flex items-end gap-2">
          <span className="num text-3xl leading-none">{formatValue(latest?.value)}</span>
          <span className="pb-0.5 text-[12px] text-fg-3">{sensor.unit}</span>
        </div>
      </header>
      <section className="border-t border-line px-4 py-3">
        <dl>
          <Field label="Status">
            <StatusDot status={status} />
          </Field>
          <Field label="Category">{humanize(sensor.category)}</Field>
          <Field label="Type">{sensor.type}</Field>
          <Field label="Unit">
            <span className="num">{sensor.unit}</span>
          </Field>
          <Field label="Nominal rate">
            <span className="num">{sensor.sampling_hz ? `${sensor.sampling_hz} Hz` : "—"}</span>
          </Field>
          <Field label="Emitted rate">
            <span className="num">{sim ? `${1 / sim.dt} Hz` : "—"}</span>
          </Field>
          <Field label="Last update">
            <span className="num text-[12px]">{latest ? `t ${formatSimTime(latest.t)}` : "—"}</span>
          </Field>
          <Field label="Timestamp">
            <span className="num text-[12px]">{wall ? wall.toLocaleTimeString() : "—"}</span>
          </Field>
          <Field label="Data quality">{latest ? "valid" : "—"}</Field>
          <Field label="Source">
            <SimBadge label={sensor.source} />
          </Field>
        </dl>
        <p className="mt-2 text-[11px] leading-relaxed text-fg-3">
          V1 emits every sensor at the simulator tick rate. Nominal rates apply at hardware integration.
        </p>
      </section>
      <section className="border-t border-line px-4 py-3">
        <h3 className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
          Associated components
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {sensor.component_ids.map((cid) => (
            <button
              key={cid}
              onClick={() => {
                selectComponent(cid);
                router.push("/twin");
              }}
              className="rounded border border-line px-2 py-1 text-[12px] text-fg-2 hover:border-accent/50 hover:text-accent"
            >
              {components.find((c) => c.component_id === cid)?.name ?? cid} →
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Event markers (anomaly onsets) on the run timeline. Clicking one moves the chart there. */
function Timeline() {
  const simTime = useApp((s) => s.simTime);
  const anomalies = useApp((s) => s.anomalies);
  const focus = useApp((s) => s.sensorFocus);
  const focusSensor = useApp((s) => s.focusSensor);
  const selectAnomaly = useApp((s) => s.selectAnomaly);
  const markers = useMemo(() => Object.values(anomalies).sort((a, b) => a.onset_t - b.onset_t), [anomalies]);
  const span = Math.max(simTime, 1);

  return (
    <div className="flex items-center gap-4 border-t border-line bg-surface px-4 py-2.5 text-[12px]">
      <span className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">Timeline</span>
      <div className="relative h-4 flex-1">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-surface-elevated">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-accent/30"
            style={{ width: simTime ? "100%" : "0%" }}
          />
        </div>
        {focus && (
          <span
            className="absolute top-0 h-4 w-px bg-attention"
            style={{ left: `${Math.min(100, (focus.t / span) * 100)}%` }}
            aria-hidden
          />
        )}
        {markers.map((a) => (
          <button
            key={a.anomaly_id}
            title={`${a.anomaly_id} · ${a.type.replace(/_/g, " ")} · t ${formatSimTime(a.onset_t)}`}
            aria-label={`Event ${a.anomaly_id} at t ${formatSimTime(a.onset_t)}`}
            onClick={() => {
              selectAnomaly(a.anomaly_id);
              focusSensor(a.sensor_ids[0], a.onset_t);
            }}
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-bg hover:scale-125"
            style={{
              left: `${Math.min(100, (a.onset_t / span) * 100)}%`,
              background: SEVERITY_META[a.severity].hex,
            }}
          />
        ))}
      </div>
      <span className="num text-fg-2">0:00 → {formatSimTime(simTime)}</span>
      <span className="text-fg-3">
        {markers.length ? `${markers.length} event${markers.length > 1 ? "s" : ""}` : "No events yet"}
      </span>
    </div>
  );
}

export default function SensorsPage() {
  const {
    load,
    sensors,
    components,
    selectedSensorId,
    selectedComponentId,
    selectComponent,
    sim,
    sensorFocus,
    clearSensorFocus,
  } = useApp();
  const [query, setQuery] = useState("");
  const [windowS, setWindowS] = useState(60);
  const filterComponent = components.find((c) => c.component_id === selectedComponentId);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sensors.filter(
      (s) =>
        (!filterComponent || s.component_ids.includes(filterComponent.component_id)) &&
        (!q || s.name.toLowerCase().includes(q) || s.sensor_id.includes(q)),
    );
  }, [sensors, filterComponent, query]);

  const grouped = useMemo(() => {
    const m = new Map<string, Sensor[]>();
    list.forEach((s) => m.set(s.category, [...(m.get(s.category) ?? []), s]));
    return [...m.entries()];
  }, [list]);

  const sensor = sensors.find((s) => s.sensor_id === selectedSensorId);
  const numeric = sensor && !["occupancy", "seat_belt", "gnss"].includes(sensor.type);
  const latestValue = useApp((s) => (sensor ? s.latest[sensor.sensor_id]?.value : undefined));

  if (load === "error") {
    return (
      <div className="p-8">
        <EmptyState title="Sensor data unavailable" hint="The API is not reachable." />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[600px] flex-col">
      <SystemStrip />
      <div className="flex min-h-0 flex-1">
        {/* left: categories + selection */}
        <aside className="flex w-80 shrink-0 flex-col border-r border-line bg-surface">
          <div className="space-y-2 border-b border-line p-3">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter sensors…"
              className="w-full rounded border border-line bg-surface-elevated px-2.5 py-1.5 text-[12px] placeholder:text-fg-3"
            />
            <select
              value={selectedComponentId ?? ""}
              onChange={(e) => selectComponent(e.target.value || null)}
              aria-label="Filter by component"
              className="w-full rounded border border-line bg-surface-elevated px-2 py-1.5 text-[12px]"
            >
              <option value="">All components</option>
              {components.map((c) => (
                <option key={c.component_id} value={c.component_id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {load === "ready" ? (
              <SensorList list={list} grouped={grouped} />
            ) : (
              <p className="p-4 text-[12px] text-fg-3">Loading…</p>
            )}
          </div>
        </aside>

        {/* center: chart */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-3 px-4 pt-3">
            <div className="min-w-0">
              <h2 className="truncate text-[14px] font-medium">{sensor?.name ?? "Select a sensor"}</h2>
              <p className="text-[11px] text-fg-3">
                {sim?.status === "paused"
                  ? "Paused: hover the chart to inspect readings at any timestamp."
                  : "Hover the chart to inspect a reading at a timestamp."}
              </p>
            </div>
            {sensorFocus && (
              <button
                onClick={clearSensorFocus}
                className="ml-auto rounded-md border border-attention/50 bg-attention/10 px-2.5 py-1 text-[11px] text-attention hover:bg-attention/20"
              >
                Viewing t {formatSimTime(sensorFocus.t)} · Back to live
              </button>
            )}
            {numeric && (
              <div className="flex rounded-md border border-line p-0.5">
                {WINDOWS.map((w) => (
                  <button
                    key={w}
                    onClick={() => setWindowS(w)}
                    aria-pressed={windowS === w}
                    className={`num rounded px-2 py-0.5 text-[11px] ${
                      windowS === w ? "bg-surface-elevated text-fg" : "text-fg-3 hover:text-fg"
                    }`}
                  >
                    {w}s
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="min-h-0 flex-1 p-3">
            {!sensor ? (
              <EmptyState title="No sensor selected" />
            ) : numeric ? (
              sensorFocus ? (
                <FocusChart
                  sensorId={sensor.sensor_id}
                  unit={sensor.unit}
                  t={sensorFocus.t}
                  windowS={windowS}
                />
              ) : (
                <SensorChart sensorId={sensor.sensor_id} unit={sensor.unit} windowS={windowS} />
              )
            ) : (
              <div className="rounded-lg border border-line bg-surface p-4">
                <p className="mb-3 text-[12px] text-fg-3">Current value (non-numeric signal)</p>
                <StructuredValue value={latestValue} />
              </div>
            )}
          </div>
        </section>

        {/* right: details */}
        <aside className="w-80 shrink-0 overflow-auto border-l border-line bg-surface">
          {sensor ? <SensorDetail sensor={sensor} /> : <EmptyState title="No sensor selected" />}
        </aside>
      </div>
      <Timeline />
    </div>
  );
}
