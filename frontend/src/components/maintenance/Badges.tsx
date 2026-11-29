import { RISK_META } from "@/lib/status";
import type { RiskLevel, TrendState } from "@/lib/types";

export function RiskBadge({ risk }: { risk: RiskLevel }) {
  const m = RISK_META[risk];
  return (
    <span
      className="inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-medium whitespace-nowrap"
      style={{ color: m.hex, borderColor: `${m.hex}55`, background: `${m.hex}14` }}
    >
      <span aria-hidden className="text-[9px]">
        {m.glyph}
      </span>
      {m.label}
    </span>
  );
}

const STATE_LABEL: Record<TrendState, string> = {
  insufficient_data: "Collecting data",
  stable: "No trend",
  levelling_off: "Levelling off",
  trending: "Trending",
  exceeded: "Limit exceeded",
};

export function TrendStateLabel({ state }: { state: TrendState }) {
  return (
    <span className="rounded border border-line bg-surface-elevated px-1.5 py-px text-[11px] text-fg-2">
      {STATE_LABEL[state]}
    </span>
  );
}
