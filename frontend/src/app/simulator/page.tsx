"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/store";
import { EmptyState } from "@/components/ui/Card";
import { SimBadge } from "@/components/ui/SimBadge";
import { ConfigForm } from "@/components/crash/ConfigForm";
import { StateMachine } from "@/components/crash/StateMachine";
import { IncidentResult } from "@/components/crash/IncidentResult";
import type { CrashConfig, Incident } from "@/lib/types";

const BUSY = new Set(["running", "event_detected", "post_event", "replay"]);

export default function SimulatorPage() {
  const { load, scenarios, crash, activeIncident, vehicleState, simControl } = useApp();
  const [draft, setConfig] = useState<CrashConfig | null>(null);
  const [preparedKey, setPreparedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [viewed, setViewed] = useState<Incident | null>(null);

  // until the operator edits anything, the form shows the front-impact defaults
  const defaults = useMemo(
    () => scenarios.find((sc) => sc.scenario_type === "front_impact")?.defaults ?? null,
    [scenarios],
  );
  const config = draft ?? defaults;

  const key = useMemo(() => JSON.stringify(config), [config]);
  const busy = !!crash && BUSY.has(crash.state);
  const postEvent = !!vehicleState?.active_incident_id;
  const prepared = !!crash && crash.state === "ready" && preparedKey === key;

  // incident to show: the one just produced, else the vehicle's active incident
  const incidentId = crash?.state === "completed" ? crash.incident_id : vehicleState?.active_incident_id;
  useEffect(() => {
    if (!incidentId) return;
    if (activeIncident?.incident_id === incidentId) return;
    let alive = true;
    api
      .incident(incidentId)
      .then((i) => alive && setViewed(i))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [incidentId, activeIncident]);
  const incident =
    activeIncident?.incident_id === incidentId
      ? activeIncident
      : viewed?.incident_id === incidentId
        ? viewed
        : null;

  const prepare = async () => {
    if (!config) return;
    setPending(true);
    setError(null);
    try {
      const info = await api.createCrash(config);
      useApp.setState({ crash: info });
      setPreparedKey(key);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  };
  const run = async () => {
    if (!crash) return;
    setPending(true);
    setError(null);
    try {
      const info = await api.crashControl(crash.simulation_id, "start");
      useApp.setState({ crash: info });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  };

  if (load === "error") {
    return (
      <div className="p-8">
        <EmptyState title="Simulator unavailable" hint="The API is not reachable." />
      </div>
    );
  }

  return (
    <div className="grid gap-4 p-4 xl:grid-cols-[420px_minmax(0,1fr)]">
      <section className="rounded-lg border border-line bg-surface">
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <h1 className="text-[15px] font-semibold">Crash simulator</h1>
            <p className="text-[11px] text-fg-3">Deterministic scenario model. Not real crash physics.</p>
          </div>
          <SimBadge />
        </header>
        <div className="p-4">
          {config ? (
            <ConfigForm
              scenarios={scenarios}
              config={config}
              onChange={(c) => {
                setConfig(c);
                setError(null);
              }}
              disabled={busy || pending}
            />
          ) : (
            <div className="h-96 animate-pulse rounded bg-surface-elevated" />
          )}
        </div>
        <footer className="space-y-2 border-t border-line px-4 py-3">
          {error && (
            <p
              role="alert"
              className="rounded border border-critical/40 bg-critical/10 px-2.5 py-1.5 text-[12px] text-critical"
            >
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              onClick={() => void prepare()}
              disabled={!config || busy || pending || prepared}
              className="flex-1 rounded-md border border-line bg-surface-elevated px-3 py-2 text-[13px] text-fg-2 hover:text-fg disabled:opacity-40"
            >
              {prepared ? "✓ Validated" : "Validate & prepare"}
            </button>
            <button
              onClick={() => void run()}
              disabled={!prepared || busy || pending || postEvent}
              className="flex-1 rounded-md border border-critical/50 bg-critical/15 px-3 py-2 text-[13px] font-medium text-critical hover:bg-critical/25 disabled:opacity-40"
            >
              ▶ Run crash simulation
            </button>
          </div>
          {postEvent && (
            <p className="text-[11px] text-fg-3">
              The vehicle is in a post-event state. Reset it before running another scenario.
            </p>
          )}
        </footer>
      </section>

      <div className="flex min-w-0 flex-col gap-4">
        <section className="rounded-lg border border-line bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center gap-3 text-[12px]">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
              Simulation state
            </h2>
            {crash && (
              <span className="num text-fg-3">
                {crash.simulation_id} · {crash.scenario_id} · seed {crash.config.seed} ·{" "}
                {crash.simulation_version}
              </span>
            )}
          </div>
          <StateMachine
            state={crash?.state ?? (config ? "configuring" : "idle")}
            progress={crash?.progress ?? 0}
          />
          {crash?.state === "failed" && crash.error && (
            <p className="mt-3 rounded border border-critical/40 bg-critical/10 px-3 py-2 text-[12px] text-critical">
              {crash.error}
            </p>
          )}
          {crash?.state === "event_detected" && (
            <p className="mt-3 text-[13px] font-medium text-critical">
              Event detected: evaluating the impact…
            </p>
          )}
        </section>

        {postEvent && (
          <section className="flex flex-wrap items-center gap-3 rounded-lg border border-critical/40 bg-critical/5 px-4 py-3">
            <span className="h-2 w-2 rounded-full bg-critical" />
            <p className="flex-1 text-[13px]">
              Vehicle in post-event state for{" "}
              <span className="num font-medium">{vehicleState?.active_incident_id}</span>. Normal simulation
              is paused and component health includes estimated damage.
            </p>
            <button
              onClick={() => void simControl("reset")}
              className="rounded-md border border-line bg-surface-elevated px-3 py-1.5 text-[12px] text-fg-2 hover:text-fg"
            >
              Reset vehicle
            </button>
          </section>
        )}

        {incident ? (
          <IncidentResult incident={incident} />
        ) : (
          <EmptyState
            title={busy ? "Simulation running…" : "No incident yet"}
            hint="Configure a scenario, validate it, then run it. The incident record, damage and passenger assessments appear here."
          />
        )}
      </div>
    </div>
  );
}
