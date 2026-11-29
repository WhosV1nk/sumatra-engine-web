"use client";

import { useReplay } from "@/lib/replayStore";
import { currentMarker, phaseAt, poseAt } from "@/lib/replay";
import type { IncidentEvent, ReplayData } from "@/lib/types";

const PHASE_LABEL = { pre_event: "Pre-event", event: "Event", post_event: "Post-event" } as const;

/** Chronological event markers; the current one follows the replay clock (PRD §5.8–5.9). */
export function EventTimeline({ markers }: { markers: IncidentEvent[] }) {
  const cursor = useReplay((s) => s.cursor);
  const seek = useReplay((s) => s.seek);
  const pause = useReplay((s) => s.pause);
  const current = currentMarker(markers, cursor);
  return (
    <ol className="space-y-0.5">
      {markers.map((m) => {
        const passed = m.timestamp_offset_ms / 1000 <= cursor + 1e-9;
        const active = current?.event_id === m.event_id;
        return (
          <li key={m.event_id}>
            <button
              onClick={() => {
                pause();
                seek(m.timestamp_offset_ms / 1000);
              }}
              aria-current={active ? "step" : undefined}
              className={`flex w-full items-center gap-3 rounded px-2 py-1 text-left text-[12px] ${
                active ? "bg-surface-elevated" : "hover:bg-surface-elevated/50"
              } ${passed ? "" : "opacity-50"}`}
            >
              <span
                className={`num w-20 text-right ${m.timestamp_offset_ms === 0 ? "text-critical" : "text-fg-3"}`}
              >
                {m.timestamp_offset_ms > 0 ? "+" : ""}
                {m.timestamp_offset_ms} ms
              </span>
              <span className={m.timestamp_offset_ms === 0 ? "font-medium" : ""}>{m.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Current event state at the replay cursor, overlaid on the replay twin. */
export function ReplayReadout({ data }: { data: ReplayData }) {
  const cursor = useReplay((s) => s.cursor);
  const p = poseAt(data, cursor);
  const phase = phaseAt(data.markers, cursor);
  const m = currentMarker(data.markers, cursor);
  return (
    <div className="pointer-events-none rounded-md border border-line bg-surface/90 px-3 py-2 text-[11px]">
      <div className="flex items-center gap-2">
        <span className="rounded bg-sim/20 px-1.5 font-semibold tracking-wider text-sim">REPLAY</span>
        <span className={`font-medium ${phase === "event" ? "text-critical" : "text-fg"}`}>
          {PHASE_LABEL[phase]}
        </span>
        <span className="num text-fg-3">
          t {cursor >= 0 ? "+" : ""}
          {(cursor * 1000).toFixed(0)} ms
        </span>
      </div>
      <dl className="num mt-1 grid grid-cols-4 gap-x-3 text-fg-2">
        <div>
          <dt className="text-fg-3">speed</dt>
          <dd>{p.speed_kmh.toFixed(1)}</dd>
        </div>
        <div>
          <dt className="text-fg-3">heading</dt>
          <dd>{p.heading_deg.toFixed(1)}°</dd>
        </div>
        <div>
          <dt className="text-fg-3">roll</dt>
          <dd>{p.roll_deg.toFixed(0)}°</dd>
        </div>
        <div>
          <dt className="text-fg-3">pitch</dt>
          <dd>{p.pitch_deg.toFixed(1)}°</dd>
        </div>
      </dl>
      {m && <p className="mt-1 text-fg-3">Last event: {m.label}</p>}
    </div>
  );
}
