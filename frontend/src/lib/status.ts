import type {
  AnomalyStatus,
  DamageCategory,
  HealthStatus,
  OccupantAssessmentState,
  RiskLevel,
  SensorStatus,
  Severity,
} from "./types";

// PRD §5.2 health colour logic. Always paired with a label in the UI.
export const STATUS_META: Record<HealthStatus, { label: string; hex: string; glyph: string }> = {
  normal: { label: "Normal", hex: "#3fb950", glyph: "●" },
  attention: { label: "Attention", hex: "#d6b33a", glyph: "▲" },
  degraded: { label: "Degraded", hex: "#e0823d", glyph: "◆" },
  critical: { label: "Critical", hex: "#e5534b", glyph: "■" },
  unknown: { label: "Unknown", hex: "#7d8590", glyph: "○" },
};

// Sensor status palette (PRD §5.3). "No sensors" is for components with none mapped.
export type SensorOverlayStatus = SensorStatus | "none";
export const SENSOR_STATUS_META: Record<SensorOverlayStatus, { label: string; hex: string; glyph: string }> =
  {
    active: { label: "Active", hex: "#3fb950", glyph: "●" },
    simulated: { label: "Simulated", hex: "#a78bdb", glyph: "◇" },
    degraded: { label: "Degraded", hex: "#e0823d", glyph: "◆" },
    offline: { label: "Offline", hex: "#7d8590", glyph: "○" },
    invalid: { label: "Invalid", hex: "#e5534b", glyph: "✕" },
    none: { label: "No sensors", hex: "#3a4048", glyph: "·" },
  };

const SEVERITY: SensorStatus[] = ["invalid", "offline", "degraded", "simulated", "active"];

/** Worst status among a component's sensors; display aggregation only. */
export function worstSensorStatus(statuses: (SensorStatus | undefined)[]): SensorOverlayStatus {
  if (!statuses.length) return "none";
  for (const s of SEVERITY) if (statuses.some((x) => (x ?? "offline") === s)) return s;
  return "offline";
}

export const SEVERITY_META: Record<Severity, { label: string; hex: string; glyph: string }> = {
  low: { label: "Low", hex: "#d6b33a", glyph: "▲" },
  medium: { label: "Medium", hex: "#e0823d", glyph: "◆" },
  high: { label: "High", hex: "#e5534b", glyph: "■" },
};

export const ANOMALY_STATUS_LABEL: Record<AnomalyStatus, string> = {
  new: "New",
  active: "Active",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

export const RISK_META: Record<RiskLevel, { label: string; hex: string; glyph: string }> = {
  none: { label: "No forecast", hex: "#5d6570", glyph: "·" },
  low: { label: "Low", hex: "#3fb950", glyph: "●" },
  medium: { label: "Medium", hex: "#d6b33a", glyph: "▲" },
  high: { label: "High", hex: "#e0823d", glyph: "◆" },
  exceeded: { label: "Limit exceeded", hex: "#e5534b", glyph: "■" },
};

export function formatEta(s: number | null): string {
  if (s === null) return "—";
  if (s < 90) return `${Math.round(s)} s`;
  return `${(s / 60).toFixed(1)} min`;
}

export const DAMAGE_META: Record<DamageCategory, { label: string; hex: string; glyph: string }> = {
  none: { label: "No damage est.", hex: "#3a4048", glyph: "·" },
  minor: { label: "Minor", hex: "#d6b33a", glyph: "▲" },
  moderate: { label: "Moderate", hex: "#e0823d", glyph: "◆" },
  severe: { label: "Severe", hex: "#e5534b", glyph: "■" },
};

export const OCCUPANT_META: Record<OccupantAssessmentState, { label: string; hex: string }> = {
  no_assessment: { label: "No assessment", hex: "#5d6570" },
  assessment_available: { label: "Assessment available", hex: "#7aa2c8" },
  further_assessment_recommended: { label: "Further assessment recommended", hex: "#e0823d" },
  potentially_high_risk_event: { label: "Potentially high-risk event", hex: "#e5534b" },
  uncertain: { label: "Uncertain", hex: "#a78bdb" },
};
