"use client";

import { TwinViewport } from "@/components/twin/TwinViewport";
import { ComponentPanel } from "@/components/twin/ComponentPanel";
import { CAMERA_PRESETS } from "@/components/twin/camera";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DAMAGE_META, RISK_META, SENSOR_STATUS_META, SEVERITY_META, STATUS_META } from "@/lib/status";
import { healthFor, useApp, type CameraView } from "@/lib/store";
import type { HealthStatus } from "@/lib/types";

const OVERLAYS: { id: string; label: string; milestone?: string }[] = [
  { id: "none", label: "None" },
  { id: "health", label: "Health" },
  { id: "damage", label: "Damage" },
  { id: "sensor", label: "Sensor status" },
  { id: "anomaly", label: "Anomaly" },
  { id: "risk", label: "Predictive risk" },
];

function Seg<T extends string>({
  items,
  value,
  onChange,
}: {
  items: { id: T; label: string; disabled?: boolean; title?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-md border border-line bg-surface/90 p-0.5 backdrop-blur">
      {items.map((i) => (
        <button
          key={i.id}
          disabled={i.disabled}
          title={i.title}
          onClick={() => onChange(i.id)}
          aria-pressed={value === i.id}
          className={`rounded px-2.5 py-1 text-[12px] transition-colors ${
            value === i.id
              ? "bg-surface-elevated text-fg"
              : i.disabled
                ? "cursor-not-allowed text-fg-3/60"
                : "text-fg-2 hover:text-fg"
          }`}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

function ComponentList() {
  const components = useApp((s) => s.components);
  const state = useApp((s) => s);
  const selectedId = useApp((s) => s.selectedComponentId);
  const select = useApp((s) => s.selectComponent);
  const hover = useApp((s) => s.hoverComponent);

  return (
    <ul className="space-y-px p-2">
      {components.map((c) => {
        const status: HealthStatus = healthFor(state, c.component_id)?.status ?? "unknown";
        const active = c.component_id === selectedId;
        return (
          <li key={c.component_id}>
            <button
              onClick={() => select(c.component_id)}
              onMouseEnter={() => hover(c.component_id)}
              onMouseLeave={() => hover(null)}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] ${
                active
                  ? "bg-surface-elevated text-fg"
                  : "text-fg-2 hover:bg-surface-elevated/50 hover:text-fg"
              }`}
            >
              <span
                aria-label={STATUS_META[status].label}
                className="text-[9px]"
                style={{ color: STATUS_META[status].hex }}
              >
                {STATUS_META[status].glyph}
              </span>
              <span className="flex-1 truncate">{c.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function TwinPage() {
  const { load, error, overlay, setOverlay, xray, setXray, cameraView, setCameraView, health } = useApp();

  return (
    <div className="flex h-full min-h-[560px]">
      {/* components */}
      <aside className="hidden w-52 shrink-0 flex-col border-r border-line bg-surface lg:flex">
        <div className="border-b border-line px-4 py-2.5 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
          Components
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {load === "ready" ? (
            <ComponentList />
          ) : (
            <p className="p-4 text-[12px] text-fg-3">{load === "error" ? "Unavailable" : "Loading…"}</p>
          )}
        </div>
      </aside>

      {/* viewport */}
      <section className="relative min-w-0 flex-1">
        <TwinViewport />

        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex flex-col gap-2">
            <Seg
              items={(Object.keys(CAMERA_PRESETS) as CameraView[]).map((v) => ({
                id: v,
                label: CAMERA_PRESETS[v].label,
              }))}
              value={cameraView}
              onChange={setCameraView}
            />
            <div className="flex gap-2">
              <button
                onClick={() => setCameraView("iso")}
                className="rounded-md border border-line bg-surface/90 px-2.5 py-1 text-[12px] text-fg-2 hover:text-fg"
              >
                Reset camera
              </button>
              <button
                onClick={() => setXray(!xray)}
                aria-pressed={xray}
                className={`rounded-md border px-2.5 py-1 text-[12px] ${
                  xray
                    ? "border-accent/50 bg-accent/10 text-accent"
                    : "border-line bg-surface/90 text-fg-2 hover:text-fg"
                }`}
              >
                X-ray {xray ? "on" : "off"}
              </button>
            </div>
          </div>
          <div className="pointer-events-auto">
            <Seg
              items={OVERLAYS.map((o) => ({
                id: o.id,
                label: o.label,
                disabled: !!o.milestone,
                title: o.milestone ? `Available in milestone ${o.milestone}` : undefined,
              }))}
              value={overlay}
              onChange={(v) => setOverlay(v as typeof overlay)}
            />
          </div>
        </div>

        {/* legend + status */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-end justify-between gap-2">
          {overlay === "health" ? (
            <div className="flex flex-wrap gap-1.5 rounded-md border border-line bg-surface/90 p-2">
              {(Object.keys(STATUS_META) as HealthStatus[]).map((s) => (
                <StatusBadge key={s} status={s} />
              ))}
            </div>
          ) : overlay === "damage" ? (
            <DamageLegend />
          ) : overlay === "risk" ? (
            <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-line bg-surface/90 px-2.5 py-2 text-[11px]">
              {(Object.keys(RISK_META) as (keyof typeof RISK_META)[]).map((k) => (
                <span key={k} className="flex items-center gap-1" style={{ color: RISK_META[k].hex }}>
                  <span aria-hidden className="text-[9px]">
                    {RISK_META[k].glyph}
                  </span>
                  {RISK_META[k].label}
                </span>
              ))}
              <span className="text-fg-3">· worst forecast risk per component (illustrative)</span>
            </div>
          ) : overlay === "anomaly" ? (
            <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-line bg-surface/90 px-2.5 py-2 text-[11px]">
              {(Object.keys(SEVERITY_META) as (keyof typeof SEVERITY_META)[]).map((k) => (
                <span key={k} className="flex items-center gap-1" style={{ color: SEVERITY_META[k].hex }}>
                  <span aria-hidden className="text-[9px]">
                    {SEVERITY_META[k].glyph}
                  </span>
                  {SEVERITY_META[k].label}
                </span>
              ))}
              <span className="text-fg-3">· worst open anomaly per component; dark = none</span>
            </div>
          ) : overlay === "sensor" ? (
            <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-line bg-surface/90 px-2.5 py-2 text-[11px]">
              {(Object.keys(SENSOR_STATUS_META) as (keyof typeof SENSOR_STATUS_META)[]).map((k) => (
                <span
                  key={k}
                  className="flex items-center gap-1"
                  style={{ color: SENSOR_STATUS_META[k].hex }}
                >
                  <span aria-hidden className="text-[9px]">
                    {SENSOR_STATUS_META[k].glyph}
                  </span>
                  {SENSOR_STATUS_META[k].label}
                </span>
              ))}
              <span className="text-fg-3">· worst status of each component&apos;s sensors</span>
            </div>
          ) : (
            <span />
          )}
          <div className="rounded-md border border-line bg-surface/90 px-3 py-2 text-[11px] text-fg-3">
            Drag to orbit · Right-drag to pan · Scroll to zoom · Esc to deselect
            {health && <span className="ml-2 text-fg-2">· Placeholder geometry</span>}
          </div>
        </div>

        {load === "error" && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-md border border-critical/40 bg-surface-elevated px-4 py-3 text-center text-[13px]">
            <p className="text-critical">Vehicle data unavailable</p>
            <p className="mt-1 text-[11px] text-fg-3">
              {error}. Overlays show Unknown until the API responds.
            </p>
          </div>
        )}
      </section>

      {/* detail panel */}
      <aside className="w-80 shrink-0 overflow-auto border-l border-line bg-surface">
        <ComponentPanel />
      </aside>
    </div>
  );
}

function DamageLegend() {
  const incident = useApp((s) => s.activeIncident);
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-line bg-surface/90 px-2.5 py-2 text-[11px]">
      {(Object.keys(DAMAGE_META) as (keyof typeof DAMAGE_META)[]).map((k) => (
        <span key={k} className="flex items-center gap-1" style={{ color: DAMAGE_META[k].hex }}>
          <span aria-hidden className="text-[9px]">
            {DAMAGE_META[k].glyph}
          </span>
          {DAMAGE_META[k].label}
        </span>
      ))}
      <span className="text-fg-3">
        {incident
          ? `· estimated damage, ${incident.incident_id} (scenario-based)`
          : "· no active incident: run a crash scenario to see estimated damage"}
      </span>
    </div>
  );
}
