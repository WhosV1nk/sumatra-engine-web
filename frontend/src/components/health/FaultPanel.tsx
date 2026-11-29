"use client";

import { useApp } from "@/lib/store";
import { formatSimTime } from "@/lib/format";
import { SimBadge } from "@/components/ui/SimBadge";
import { SimControls } from "@/components/sensors/SimControls";

/** Simulated fault injection (PRD §13.2 "Anomaly" mode). Clearly labelled as simulation. */
export function FaultPanel() {
  const faults = useApp((s) => s.faults);
  const sim = useApp((s) => s.sim);
  const live = useApp((s) => s.live);
  const components = useApp((s) => s.components);
  const setFault = useApp((s) => s.setFault);
  const active = new Set(sim?.active_faults ?? []);
  const ready = !!sim && live === "open";
  const nameOf = (id: string) => components.find((c) => c.component_id === id)?.name ?? id;

  return (
    <section className="rounded-lg border border-line bg-surface">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">Fault injection</h2>
        <SimBadge label="Simulation only" />
      </header>
      <div className="p-3">
        <div className="mb-3">
          <SimControls />
        </div>
        {sim?.status !== "running" && (
          <p className="mb-2 rounded border border-line bg-surface-elevated/60 px-2.5 py-1.5 text-[11px] text-fg-3">
            Faults take effect while the simulation runs.
          </p>
        )}
        <ul className="space-y-1">
          {faults.map((f) => {
            const on = active.has(f.fault_id);
            return (
              <li
                key={f.fault_id}
                className="flex items-start gap-3 rounded px-2 py-1.5 hover:bg-surface-elevated/50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13px]">
                    {f.name}
                    {on && (
                      <span className="rounded bg-sim/15 px-1.5 text-[10px] font-medium text-sim">
                        {f.one_shot ? "RUNNING" : "ACTIVE"}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-fg-3">
                    {f.description} · {nameOf(f.component_id)}
                  </p>
                </div>
                <button
                  disabled={!ready || (f.one_shot && on)}
                  onClick={() => void setFault(f.fault_id, !on)}
                  aria-pressed={on}
                  className={`shrink-0 rounded border px-2.5 py-1 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
                    on
                      ? "border-line bg-surface-elevated text-fg-2 hover:text-fg"
                      : "border-sim/40 bg-sim/10 text-sim hover:bg-sim/20"
                  }`}
                >
                  {f.one_shot ? "Trigger" : on ? "Clear" : "Inject"}
                </button>
              </li>
            );
          })}
        </ul>
        {!!sim?.fault_log.length && (
          <div className="mt-3 border-t border-line pt-2">
            <p className="mb-1 text-[10px] font-semibold tracking-[0.14em] text-fg-3 uppercase">
              Fault log (for reproduction)
            </p>
            <ul className="num max-h-24 space-y-0.5 overflow-auto text-[11px] text-fg-2">
              {sim.fault_log.map((e, i) => (
                <li key={i}>
                  t {formatSimTime(e.t)} · {e.action} · {e.fault_id}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
