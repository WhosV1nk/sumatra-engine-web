import { ANOMALY_STATUS_LABEL, SEVERITY_META } from "@/lib/status";
import type { AnomalyStatus, Severity } from "@/lib/types";

export function SeverityBadge({ severity }: { severity: Severity }) {
  const m = SEVERITY_META[severity];
  return (
    <span
      className="inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-medium"
      style={{ color: m.hex, borderColor: `${m.hex}55`, background: `${m.hex}14` }}
    >
      <span aria-hidden className="text-[9px]">
        {m.glyph}
      </span>
      {m.label}
    </span>
  );
}

const STATUS_STYLE: Record<AnomalyStatus, string> = {
  new: "border-accent/50 bg-accent/10 text-accent",
  active: "border-critical/40 bg-critical/10 text-critical",
  resolved: "border-normal/40 bg-normal/10 text-normal",
  dismissed: "border-line bg-surface-elevated text-fg-3",
};

export function AnomalyStatusBadge({ status }: { status: AnomalyStatus }) {
  return (
    <span
      className={`inline-flex rounded border px-1.5 py-px text-[11px] font-medium ${STATUS_STYLE[status]}`}
    >
      {ANOMALY_STATUS_LABEL[status]}
    </span>
  );
}

export function humanType(type: string) {
  return type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
