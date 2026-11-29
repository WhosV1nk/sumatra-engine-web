import type { CrashState } from "@/lib/types";

// PRD §5.7 simulation state machine
const STEPS: { id: CrashState; label: string }[] = [
  { id: "idle", label: "Idle" },
  { id: "configuring", label: "Configuring" },
  { id: "ready", label: "Ready" },
  { id: "running", label: "Running" },
  { id: "event_detected", label: "Event detected" },
  { id: "post_event", label: "Post-event" },
  { id: "replay", label: "Replay" },
  { id: "completed", label: "Completed" },
];

export function StateMachine({ state, progress }: { state: CrashState; progress: number }) {
  const idx = STEPS.findIndex((s) => s.id === state);
  const failed = state === "failed";
  return (
    <div>
      <ol className="flex flex-wrap items-center gap-1" aria-label="Simulation state">
        {STEPS.map((s, i) => {
          const done = !failed && idx > i;
          const current = !failed && idx === i;
          return (
            <li key={s.id} className="flex items-center gap-1">
              <span
                aria-current={current ? "step" : undefined}
                className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                  current
                    ? s.id === "event_detected"
                      ? "bg-critical/20 text-critical"
                      : "bg-accent/20 text-accent"
                    : done
                      ? "text-fg-2"
                      : "text-fg-3/60"
                }`}
              >
                {done ? "✓ " : ""}
                {s.label}
              </span>
              {i < STEPS.length - 1 && <span className="text-[10px] text-fg-3/50">→</span>}
            </li>
          );
        })}
        {failed && (
          <li className="rounded bg-critical/20 px-2 py-1 text-[11px] font-medium text-critical">Failed</li>
        )}
      </ol>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-elevated">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${failed ? "bg-critical" : "bg-accent"}`}
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>
    </div>
  );
}
