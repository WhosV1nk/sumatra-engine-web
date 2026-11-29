"use client";

import { useState } from "react";
import { useApp } from "@/lib/store";
import { formatSimTime } from "@/lib/format";

const SPEEDS = [0.5, 1, 2, 5, 10];

function Btn({
  onClick,
  children,
  primary,
  disabled,
  title,
}: {
  onClick: () => void;
  children: React.ReactNode;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`rounded-md border px-3 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        primary
          ? "border-accent/50 bg-accent/15 text-accent hover:bg-accent/25"
          : "border-line bg-surface-elevated text-fg-2 hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}

/** Simulation controls (PRD §5.3): start/pause, reset, speed, seed. */
export function SimControls() {
  const sim = useApp((s) => s.sim);
  const simTime = useApp((s) => s.simTime);
  const live = useApp((s) => s.live);
  const simError = useApp((s) => s.simError);
  const control = useApp((s) => s.simControl);
  const update = useApp((s) => s.simUpdate);
  const [seedDraft, setSeedDraft] = useState<string | null>(null);

  const ready = !!sim && live === "open";
  const running = sim?.status === "running";
  const atZero = simTime === 0;
  const seedValue = seedDraft ?? String(sim?.seed ?? "");

  const commitSeed = () => {
    const n = Number(seedDraft);
    if (seedDraft !== null && Number.isInteger(n) && n >= 0 && n !== sim?.seed) void update({ seed: n });
    setSeedDraft(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {running ? (
        <Btn onClick={() => void control("pause")} disabled={!ready}>
          ❚❚ Pause
        </Btn>
      ) : (
        <Btn
          onClick={() => void control("start")}
          disabled={!ready || !!sim?.active_incident_id || sim?.mode === "collision"}
          title={sim?.active_incident_id ? "Vehicle in post-event state: reset to resume" : undefined}
          primary
        >
          ▶ {sim?.status === "paused" ? "Resume" : "Start"}
        </Btn>
      )}
      <Btn
        onClick={() => void control("reset")}
        disabled={!ready || (atZero && sim?.status === "idle")}
        title="Return to t=0 with the same seed and clear simulated data"
      >
        ↺ Reset
      </Btn>

      <label className="ml-1 flex items-center gap-1.5 text-[12px] text-fg-3">
        Speed
        <select
          value={sim?.speed ?? 1}
          disabled={!ready}
          onChange={(e) => void update({ speed: Number(e.target.value) })}
          className="num rounded border border-line bg-surface-elevated px-1.5 py-1 text-fg"
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
      </label>

      <label
        className="flex items-center gap-1.5 text-[12px] text-fg-3"
        title={atZero ? "Deterministic seed for this run" : "Reset to change the seed"}
      >
        Seed
        <input
          value={seedValue}
          disabled={!ready || !atZero}
          inputMode="numeric"
          onChange={(e) => setSeedDraft(e.target.value.replace(/\D/g, ""))}
          onBlur={commitSeed}
          onKeyDown={(e) => e.key === "Enter" && commitSeed()}
          className="num w-20 rounded border border-line bg-surface-elevated px-1.5 py-1 text-fg disabled:text-fg-3"
        />
      </label>

      <div className="ml-2 flex items-center gap-2 text-[12px]">
        <span className="text-fg-3">t</span>
        <span className="num text-fg">{formatSimTime(simTime)}</span>
      </div>

      {simError && <span className="text-[12px] text-critical">{simError}</span>}
    </div>
  );
}
