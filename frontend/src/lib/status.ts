import type { HealthStatus } from "./types";

// PRD §5.2 health colour logic. Always paired with a label in the UI.
export const STATUS_META: Record<HealthStatus, { label: string; hex: string; glyph: string }> = {
  normal: { label: "Normal", hex: "#3fb950", glyph: "●" },
  attention: { label: "Attention", hex: "#d6b33a", glyph: "▲" },
  degraded: { label: "Degraded", hex: "#e0823d", glyph: "◆" },
  critical: { label: "Critical", hex: "#e5534b", glyph: "■" },
  unknown: { label: "Unknown", hex: "#7d8590", glyph: "○" },
};
