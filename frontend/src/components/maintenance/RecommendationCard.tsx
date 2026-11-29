"use client";

import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";
import { formatSimTime, formatValue } from "@/lib/format";
import { formatEta } from "@/lib/status";
import { SimBadge } from "@/components/ui/SimBadge";
import type { MaintenanceRecommendation } from "@/lib/types";
import { RiskBadge } from "./Badges";

/** PRD §5.6 recommendation format: component, reason, evidence, risk, action, confidence, date. */
export function RecommendationCard({ rec }: { rec: MaintenanceRecommendation }) {
  const router = useRouter();
  const components = useApp((s) => s.components);
  const selectAnomaly = useApp((s) => s.selectAnomaly);
  const comp = components.find((c) => c.component_id === rec.component_id);
  const ev = rec.evidence;
  const open = rec.status === "open";

  return (
    <article className={`rounded-lg border border-line bg-surface p-3 ${open ? "" : "opacity-60"}`}>
      <header className="flex flex-wrap items-center gap-2">
        <span className="num text-[11px] text-fg-3">{rec.recommendation_id}</span>
        <RiskBadge risk={rec.risk} />
        <span
          className={`rounded border px-1.5 py-px text-[10px] font-medium ${
            open ? "border-accent/50 text-accent" : "border-line text-fg-3"
          }`}
        >
          {open ? "Open" : "Closed"}
        </span>
        <span className="ml-auto">
          <SimBadge label="Illustrative" />
        </span>
      </header>
      <h3 className="mt-2 text-[13px] font-medium">{comp?.name ?? rec.component_id}</h3>
      <p className="mt-1 text-[13px]">{rec.action}</p>

      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
        <dt className="text-fg-3">Reason</dt>
        <dd className="col-span-2 -mt-1 text-fg-2">{rec.reason}</dd>
        <dt className="text-fg-3">Current / limit</dt>
        <dd className="num text-right">
          {ev.current !== null ? formatValue(ev.current) : "—"} / {ev.limit}
        </dd>
        <dt className="text-fg-3">Trend</dt>
        <dd className="num text-right">
          {ev.slope_per_min !== null ? `${formatValue(ev.slope_per_min)}/min` : "—"}
        </dd>
        <dt className="text-fg-3">Time to limit</dt>
        <dd className="num text-right">
          {ev.eta_s === 0 ? "exceeded" : formatEta(ev.eta_s)}
          {ev.eta_low_s !== null && ev.eta_s !== 0 && (
            <span className="text-fg-3">
              {" "}
              ({formatEta(ev.eta_low_s)}–{ev.eta_high_s !== null ? formatEta(ev.eta_high_s) : "∞"})
            </span>
          )}
        </dd>
        <dt className="text-fg-3">Fit R²</dt>
        <dd className="num text-right">{ev.r2 !== null ? ev.r2.toFixed(2) : "—"}</dd>
        <dt className="text-fg-3">Confidence</dt>
        <dd className="num text-right">{Math.round(rec.confidence * 100)}%</dd>
        <dt className="text-fg-3">Generated</dt>
        <dd className="num text-right">
          t {formatSimTime(rec.generated_t)} · {new Date(rec.generated_at).toLocaleTimeString()}
        </dd>
        {rec.closed_t !== null && (
          <>
            <dt className="text-fg-3">Closed</dt>
            <dd className="num text-right">t {formatSimTime(rec.closed_t)}</dd>
          </>
        )}
      </dl>

      {ev.anomaly_ids.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-fg-3">Anomalies</span>
          {ev.anomaly_ids.map((id) => (
            <button
              key={id}
              onClick={() => {
                selectAnomaly(id);
                router.push("/health");
              }}
              className="num rounded border border-critical/40 px-1.5 text-critical hover:bg-critical/10"
            >
              {id}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
