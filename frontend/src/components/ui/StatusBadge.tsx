import { STATUS_META } from "@/lib/status";
import type { HealthStatus } from "@/lib/types";

/** Colour + glyph + text label, so status never relies on colour alone (PRD §5.2). */
export function StatusBadge({ status, size = "sm" }: { status: HealthStatus; size?: "sm" | "md" }) {
  const m = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border font-medium ${
        size === "md" ? "px-2 py-0.5 text-xs" : "px-1.5 py-px text-[11px]"
      }`}
      style={{ color: m.hex, borderColor: `${m.hex}55`, background: `${m.hex}14` }}
    >
      <span aria-hidden className="text-[9px] leading-none">
        {m.glyph}
      </span>
      {m.label}
    </span>
  );
}
