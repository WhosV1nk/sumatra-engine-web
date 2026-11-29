"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useApp } from "@/lib/store";
import { useReplay } from "@/lib/replayStore";
import { TwinViewport } from "@/components/twin/TwinViewport";
import { CAMERA_PRESETS } from "@/components/twin/camera";
import { SimBadge } from "@/components/ui/SimBadge";
import { EmptyState } from "@/components/ui/Card";
import { DamageList, PassengerGrid, Tile } from "./Panels";
import { ReplayControls } from "./ReplayControls";
import { SyncedCharts } from "./SyncedCharts";
import { EventTimeline, ReplayReadout } from "./EventTimeline";
import type { CameraView } from "@/lib/store";
import type { IncidentStatus } from "@/lib/types";

const SEV_HEX = { low: "#d6b33a", medium: "#e0823d", high: "#e5534b" } as const;
const STATUSES: IncidentStatus[] = ["new", "under_review", "completed", "archived"];
const VIEWS: CameraView[] = ["iso", "front", "left", "right", "top"];

function Card({
  title,
  children,
  className = "",
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border border-line bg-surface ${className}`}>
      <h2 className="border-b border-line px-4 py-2.5 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
        {title}
      </h2>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function IncidentAnalysis({ id }: { id: string }) {
  // individual selectors: the store's `t` changes every frame and must not re-render the page
  const incident = useReplay((s) => s.incident);
  const data = useReplay((s) => s.data);
  const load = useReplay((s) => s.load);
  const error = useReplay((s) => s.error);
  const overlay = useReplay((s) => s.overlay);
  const { open, setOverlay, setIncident } = useReplay.getState();
  // boolean selector: re-render only when the replay crosses t = 0, not on every cursor tick
  const preEvent = useReplay((s) => s.cursor < 0);
  const activeIncidentId = useApp((s) => s.vehicleState?.active_incident_id);
  const selectedComponentId = useApp((s) => s.selectedComponentId);
  const selectComponent = useApp((s) => s.selectComponent);
  const cameraView = useApp((s) => s.cameraView);
  const setCameraView = useApp((s) => s.setCameraView);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    void open(id);
  }, [id, open]);
  // pause playback when leaving the page; keep live state untouched
  useEffect(() => () => useReplay.getState().pause(), []);

  if (load === "error") {
    return (
      <div className="p-8">
        <EmptyState
          title={
            error?.includes("404") || error?.includes("not found")
              ? `Incident ${id} not found`
              : "Replay data unavailable"
          }
          hint={error ?? undefined}
        />
        <p className="mt-4 text-center text-[13px]">
          <Link href="/history" className="text-accent hover:underline">
            ← Event history
          </Link>
        </p>
      </div>
    );
  }
  if (!incident || !data) {
    return <div className="p-6 text-[13px] text-fg-3">Loading incident {id}…</div>;
  }

  const m = incident.metrics;
  const rollover = incident.classification === "rollover";
  const sc = incident.scenario;

  const changeStatus = async (s: IncidentStatus) => {
    try {
      setIncident(await api.setIncidentStatus(incident.incident_id, s));
      setStatusError(null);
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      {/* incident header (PRD §5.8) */}
      <header className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <Link href="/history" className="text-[12px] text-fg-3 hover:text-fg">
          ← History
        </Link>
        <h1 className="num text-[16px] font-semibold">{incident.incident_id}</h1>
        <span
          className="rounded border px-1.5 py-px text-[11px] font-medium capitalize"
          style={{ color: SEV_HEX[incident.severity], borderColor: `${SEV_HEX[incident.severity]}55` }}
        >
          {incident.severity} severity
        </span>
        <span className="text-[13px] text-fg-2">{incident.classification.replace("_", " ")}</span>
        <span className="num text-[12px] text-fg-3">{new Date(incident.timestamp).toLocaleString()}</span>
        <label className="flex items-center gap-1.5 text-[12px] text-fg-3">
          Status
          <select
            value={incident.status}
            onChange={(e) => void changeStatus(e.target.value as IncidentStatus)}
            className="rounded border border-line bg-surface-elevated px-1.5 py-1 text-fg"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        {statusError && <span className="text-[12px] text-critical">{statusError}</span>}
        <div className="ml-auto flex items-center gap-2 text-[12px]">
          <a
            href={api.exportUrl(incident.incident_id, "json")}
            download
            className="rounded border border-line px-2 py-1 text-fg-2 hover:text-fg"
          >
            Export JSON
          </a>
          <a
            href={api.exportUrl(incident.incident_id, "csv")}
            download
            className="rounded border border-line px-2 py-1 text-fg-2 hover:text-fg"
          >
            Export CSV
          </a>
          <SimBadge />
        </div>
        {activeIncidentId === incident.incident_id && (
          <p className="basis-full text-[11px] text-critical">
            This incident is the vehicle&apos;s active post-event state. Replay never changes live vehicle
            state.
          </p>
        )}
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          {/* replay twin */}
          <section className="relative h-[420px] overflow-hidden rounded-lg border border-line bg-surface">
            <TwinViewport mode="replay" />
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
              <div className="pointer-events-auto flex flex-col gap-2">
                <div className="flex rounded-md border border-line bg-surface/90 p-0.5">
                  {(["damage", "none"] as const).map((o) => (
                    <button
                      key={o}
                      onClick={() => setOverlay(o)}
                      aria-pressed={overlay === o}
                      className={`rounded px-2 py-0.5 text-[11px] ${overlay === o ? "bg-surface-elevated text-fg" : "text-fg-3"}`}
                    >
                      {o === "damage" ? "Damage overlay" : "No overlay"}
                    </button>
                  ))}
                </div>
                <div className="flex rounded-md border border-line bg-surface/90 p-0.5">
                  {VIEWS.map((v) => (
                    <button
                      key={v}
                      onClick={() => setCameraView(v)}
                      aria-pressed={cameraView === v}
                      className={`rounded px-2 py-0.5 text-[11px] ${cameraView === v ? "bg-surface-elevated text-fg" : "text-fg-3"}`}
                    >
                      {CAMERA_PRESETS[v].label}
                    </button>
                  ))}
                </div>
              </div>
              <ReplayReadout data={data} />
            </div>
            <p className="pointer-events-none absolute bottom-2 left-3 text-[10px] text-fg-3">
              Visualisation of the generated scenario. Not evidence of real crash physics. Ground grid shows
              motion.
            </p>
          </section>
          <ReplayControls />
          <SyncedCharts data={data} kind={incident.classification} />
        </div>

        <div className="flex flex-col gap-4">
          <Card title="Event timeline">
            <EventTimeline markers={data.markers} />
          </Card>
          <Card title="Event summary">
            <p className="text-[13px] leading-relaxed">{incident.summary}</p>
            <dl className="num mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
              <dt className="text-fg-3">Scenario</dt>
              <dd className="text-right">{incident.scenario_id}</dd>
              <dt className="text-fg-3">Speed / striking</dt>
              <dd className="text-right">
                {sc.vehicle_speed_kmh} / {sc.other_vehicle_speed_kmh} km/h
              </dd>
              <dt className="text-fg-3">Direction · location</dt>
              <dd className="text-right">
                {sc.impact_direction} · {sc.impact_location}
              </dd>
              <dt className="text-fg-3">Severity · manoeuvre</dt>
              <dd className="text-right">
                {sc.severity} · {sc.maneuver}
              </dd>
              <dt className="text-fg-3">Seed · version</dt>
              <dd className="text-right">
                {incident.seed} · {incident.simulation_version}
              </dd>
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-fg-3">{incident.uncertainty}</p>
          </Card>
          <Card title="Evidence">
            <div className="grid grid-cols-2 gap-2">
              <Tile label="Speed at t=0" value={m.speed_at_impact_kmh.toFixed(0)} unit="km/h" />
              {rollover ? (
                <Tile label="Max roll" value={m.max_roll_deg.toFixed(0)} unit="°" />
              ) : (
                <Tile label="Δv (measured)" value={m.delta_v_kmh.toFixed(1)} unit="km/h" />
              )}
              <Tile label="Peak accel" value={m.peak_accel_g.toFixed(1)} unit="g" />
              <Tile label="Pulse" value={String(m.pulse_duration_ms)} unit="ms" />
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-fg-2">
              Event zero was <strong>detected from the signals</strong>:{" "}
              {rollover
                ? "roll rate above 100 °/s for 0.1 s"
                : "horizontal acceleration above 4 g for two consecutive samples"}
              . Δv is the integral of the acceleration pulse ({m.pulse_duration_ms} ms window).
            </p>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Damage assessment${preEvent ? " (applies from t = 0)" : ""}`}>
          <DamageList
            damage={incident.damage}
            pending={preEvent}
            selectedId={selectedComponentId}
            onSelect={(cid) => selectComponent(cid)}
          />
        </Card>
        <Card title="Passenger assessment">
          <PassengerGrid occupants={incident.occupants} />
        </Card>
      </div>
    </div>
  );
}
