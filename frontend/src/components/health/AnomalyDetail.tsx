"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/lib/api";
import { useApp, type Point } from "@/lib/store";
import { formatSimTime, formatValue } from "@/lib/format";
import { Field } from "@/components/ui/Card";
import { SimBadge } from "@/components/ui/SimBadge";
import { AnomalyStatusBadge, SeverityBadge, humanType } from "./Badges";
import type { Anomaly } from "@/lib/types";

const PAD_BEFORE = 20;
const PAD_AFTER = 10;

/** Signal around the anomaly window, from backend history (600 s retained). */
function EvidenceChart({ anomaly, sensorId, unit }: { anomaly: Anomaly; sensorId: string; unit: string }) {
  const simTime = useApp((s) => s.simTime);
  const [points, setPoints] = useState<Point[] | null>(null);
  const end = anomaly.resolved_t ?? anomaly.evidence.window_end_t;
  const from = Math.max(0, anomaly.onset_t - PAD_BEFORE);
  const to = end + PAD_AFTER;
  // refetch at most once per ~2 s of sim time while the window is still open
  const bucket = to > simTime ? Math.floor(simTime / 2) : -1;

  useEffect(() => {
    let alive = true;
    api
      .sensorHistory(sensorId, 600, 6000)
      .then((h) => {
        if (!alive) return;
        setPoints(
          h.samples.flatMap((s) =>
            typeof s.value === "number" && s.t >= from && s.t <= to ? [{ t: s.t, v: s.value }] : [],
          ),
        );
      })
      .catch(() => alive && setPoints([]));
    return () => {
      alive = false;
    };
  }, [sensorId, from, to, bucket]);

  if (points === null) return <div className="h-36 animate-pulse rounded bg-surface-elevated" />;
  if (!points.length)
    return (
      <p className="rounded border border-dashed border-line px-3 py-6 text-center text-[12px] text-fg-3">
        No valid samples in this window{anomaly.type === "signal_missing" ? " (the signal was missing)" : ""}.
      </p>
    );
  const threshold = typeof anomaly.evidence.threshold === "number" ? anomaly.evidence.threshold : null;
  const showThreshold = threshold !== null && ["range", "hard_deceleration"].includes(anomaly.evidence.rule);

  return (
    <div className="h-36">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <XAxis
            dataKey="t"
            type="number"
            domain={[from, to]}
            tickFormatter={(t: number) => formatSimTime(t)}
            stroke="#5d6570"
            tick={{ fontSize: 10 }}
            tickLine={false}
            minTickGap={30}
          />
          <YAxis
            domain={["auto", "auto"]}
            width={44}
            stroke="#5d6570"
            tick={{ fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => formatValue(v)}
          />
          <ReferenceArea x1={anomaly.onset_t} x2={end} fill="#e5534b" fillOpacity={0.08} />
          {showThreshold && <ReferenceLine y={threshold} stroke="#e0823d" strokeDasharray="4 3" />}
          <Tooltip
            isAnimationActive={false}
            contentStyle={{
              background: "#1b1f26",
              border: "1px solid #333a45",
              borderRadius: 6,
              fontSize: 11,
            }}
            labelFormatter={(t) => `t = ${formatSimTime(Number(t))}`}
            formatter={(v) => [`${formatValue(Number(v))} ${unit}`, "value"]}
          />
          <Line dataKey="v" stroke="#7aa2c8" strokeWidth={1.4} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** PRD §17 evidence chain: assessment -> anomaly -> sensor evidence -> timeline. */
export function AnomalyDetail({ anomaly }: { anomaly: Anomaly }) {
  const router = useRouter();
  const sensors = useApp((s) => s.sensors);
  const components = useApp((s) => s.components);
  const selectComponent = useApp((s) => s.selectComponent);
  const focusSensor = useApp((s) => s.focusSensor);
  const dismiss = useApp((s) => s.dismissAnomaly);
  const primary = sensors.find((s) => s.sensor_id === anomaly.sensor_ids[0]);
  const comp = components.find((c) => c.component_id === anomaly.component_id);
  const open = anomaly.status === "new" || anomaly.status === "active";
  const ev = anomaly.evidence;
  const fmt = (v: number | string | null) => (v === null ? "—" : typeof v === "number" ? formatValue(v) : v);

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-4 pb-3">
        <div className="flex items-center gap-2">
          <span className="num text-[11px] text-fg-3">{anomaly.anomaly_id}</span>
          <SeverityBadge severity={anomaly.severity} />
          <AnomalyStatusBadge status={anomaly.status} />
          <span className="ml-auto">
            <SimBadge label={anomaly.source} />
          </span>
        </div>
        <h2 className="mt-2 text-base font-semibold">{humanType(anomaly.type)}</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-fg-2">{anomaly.description}</p>
      </header>

      <section className="border-t border-line px-4 py-3">
        <h3 className="mb-1 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
          Recommendation
        </h3>
        <p className="text-[13px]">{anomaly.recommendation}</p>
        <p className="mt-1 text-[11px] text-fg-3">
          Generated by a prototype rule. Not a validated diagnosis.
        </p>
      </section>

      <section className="border-t border-line px-4 py-3">
        <h3 className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">Evidence</h3>
        {primary && <EvidenceChart anomaly={anomaly} sensorId={primary.sensor_id} unit={primary.unit} />}
        <dl className="mt-2">
          <Field label="Rule">
            <span className="num text-[12px]">{ev.rule}</span>
          </Field>
          <Field label="Threshold">
            <span className="num">{fmt(ev.threshold)}</span>
          </Field>
          <Field label="Latest observed">
            <span className="num">{fmt(ev.observed)}</span>
          </Field>
          <Field label="Peak">
            <span className="num">{fmt(ev.peak)}</span>
          </Field>
          <Field label="Detection strength">
            <span className="num">{Math.round(anomaly.confidence * 100)}%</span>
          </Field>
          <Field label="Onset → detected">
            <span className="num text-[12px]">
              {formatSimTime(anomaly.onset_t)} → {formatSimTime(anomaly.t)}
            </span>
          </Field>
          <Field label="Resolved">
            <span className="num text-[12px]">
              {anomaly.resolved_t !== null ? formatSimTime(anomaly.resolved_t) : "—"}
            </span>
          </Field>
        </dl>
      </section>

      <section className="border-t border-line px-4 py-3">
        <h3 className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">Signals</h3>
        <div className="flex flex-col gap-1">
          {anomaly.sensor_ids.map((sid) => (
            <button
              key={sid}
              onClick={() => {
                focusSensor(sid, anomaly.onset_t);
                router.push("/sensors");
              }}
              className="flex items-center justify-between rounded bg-surface-elevated/60 px-2 py-1.5 text-left text-[12px] hover:bg-surface-elevated"
            >
              <span>{sensors.find((s) => s.sensor_id === sid)?.name ?? sid}</span>
              <span className="text-accent">View at t {formatSimTime(anomaly.onset_t)} →</span>
            </button>
          ))}
        </div>
      </section>

      <section className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
        <button
          onClick={() => {
            selectComponent(anomaly.component_id);
            router.push("/twin");
          }}
          className="rounded border border-line px-2.5 py-1 text-[12px] text-fg-2 hover:border-accent/50 hover:text-accent"
        >
          {comp?.name ?? anomaly.component_id} on twin →
        </button>
        {open && (
          <button
            onClick={() => void dismiss(anomaly.anomaly_id)}
            className="ml-auto rounded border border-line px-2.5 py-1 text-[12px] text-fg-3 hover:text-fg"
            title="Demonstration workflow: removes its health penalty; the record is kept"
          >
            Dismiss
          </button>
        )}
      </section>
    </div>
  );
}
