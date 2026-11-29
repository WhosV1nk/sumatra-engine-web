"use client";

import { useEffect } from "react";
import { advance, nextMarker, phaseAt, phaseStart, prevMarker, SPEEDS, type ReplayPhase } from "@/lib/replay";
import { tRange, useReplay } from "@/lib/replayStore";
import { formatSimTime } from "@/lib/format";

/**
 * Drives the replay clock while playing. Elapsed time is measured with
 * performance.now() (not rAF timestamps, whose base and cadence vary), so
 * playback speed is exact even when frames are irregular. Playback pauses when
 * the tab is hidden instead of jumping ahead on return.
 */
export function useReplayClock() {
  const playing = useReplay((s) => s.playing);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const st = useReplay.getState();
      const [lo, hi] = tRange(st.data);
      const dt = Math.min(2, Math.max(0, (now - last) / 1000)); // safety cap only
      last = now;
      const { t, ended } = advance(st.t, dt, st.speed, lo, hi);
      st.setT(t);
      if (ended) {
        useReplay.setState({ playing: false, cursor: t });
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const onVisibility = () => {
      if (document.hidden) useReplay.getState().pause();
    };
    document.addEventListener("visibilitychange", onVisibility);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      // credit the time since the last frame so pausing lands on the exact position
      const st = useReplay.getState();
      if (st.data && st.t < tRange(st.data)[1]) {
        const [lo, hi] = tRange(st.data);
        const dt = Math.min(2, Math.max(0, (performance.now() - last) / 1000));
        const { t } = advance(st.t, dt, st.speed, lo, hi);
        useReplay.setState({ t, cursor: t });
      }
    };
  }, [playing]);
}

const fmtT = (t: number) => `${t < 0 ? "−" : "+"}${formatSimTime(Math.abs(t))}`;

const PHASES: { id: ReplayPhase; label: string }[] = [
  { id: "pre_event", label: "Pre-event" },
  { id: "event", label: "Event" },
  { id: "post_event", label: "Post-event" },
];

export function ReplayControls() {
  useReplayClock();
  const data = useReplay((s) => s.data);
  const cursor = useReplay((s) => s.cursor);
  const playing = useReplay((s) => s.playing);
  const speed = useReplay((s) => s.speed);
  const { play, pause, seek, setSpeed } = useReplay.getState();
  if (!data) return null;
  const [lo, hi] = tRange(data);
  const markers = data.markers;
  const phase = phaseAt(markers, cursor);
  const pct = (x: number) => ((x - lo) / (hi - lo)) * 100;

  const jumpPhase = (p: ReplayPhase) => {
    seek(phaseStart(p, markers, lo));
    if (p === "event") setSpeed(0.1); // slow motion through the impact
  };

  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface px-3 py-2.5">
      <div className="relative h-6">
        {/* marker ticks */}
        {markers.map((m) => {
          const x = m.timestamp_offset_ms / 1000;
          if (x < lo || x > hi) return null;
          return (
            <button
              key={m.event_id}
              onClick={() => seek(x)}
              title={`${m.label} (${m.timestamp_offset_ms} ms)`}
              aria-label={`Seek to ${m.label}`}
              className={`absolute top-0 h-2.5 w-1 -translate-x-1/2 rounded-sm ${
                m.timestamp_offset_ms === 0 ? "bg-critical" : "bg-fg-3 hover:bg-fg"
              }`}
              style={{ left: `${pct(x)}%` }}
            />
          );
        })}
        <input
          type="range"
          min={lo}
          max={hi}
          step={0.005}
          value={cursor}
          onChange={(e) => {
            pause();
            seek(Number(e.target.value));
          }}
          aria-label="Replay position"
          className="absolute inset-x-0 bottom-0 w-full accent-[#7aa2c8]"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <button
          onClick={() => seek(lo)}
          title="Restart"
          aria-label="Restart"
          className="rounded border border-line px-2 py-1 hover:bg-surface-elevated"
        >
          ⏮
        </button>
        <button
          onClick={() => {
            const m = prevMarker(markers, cursor);
            if (m) seek(m.timestamp_offset_ms / 1000);
          }}
          title="Previous event marker"
          aria-label="Previous event marker"
          className="rounded border border-line px-2 py-1 hover:bg-surface-elevated"
        >
          ◀◆
        </button>
        <button
          onClick={() => (playing ? pause() : play())}
          aria-label={playing ? "Pause" : "Play"}
          className="w-20 rounded border border-accent/50 bg-accent/15 px-2 py-1 font-medium text-accent hover:bg-accent/25"
        >
          {playing ? "❚❚ Pause" : "▶ Play"}
        </button>
        <button
          onClick={() => {
            const m = nextMarker(markers, cursor);
            if (m) seek(m.timestamp_offset_ms / 1000);
          }}
          title="Next event marker"
          aria-label="Next event marker"
          className="rounded border border-line px-2 py-1 hover:bg-surface-elevated"
        >
          ◆▶
        </button>

        <span className="num ml-1 w-24 text-[13px]">t {fmtT(cursor)}</span>

        <label className="flex items-center gap-1.5 text-fg-3">
          Speed
          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="num rounded border border-line bg-surface-elevated px-1.5 py-1 text-fg"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex rounded-md border border-line p-0.5" role="group" aria-label="Phase">
          {PHASES.map((p) => (
            <button
              key={p.id}
              onClick={() => jumpPhase(p.id)}
              aria-pressed={phase === p.id}
              className={`rounded px-2 py-0.5 text-[11px] ${
                phase === p.id
                  ? p.id === "event"
                    ? "bg-critical/20 text-critical"
                    : "bg-surface-elevated text-fg"
                  : "text-fg-3 hover:text-fg"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
