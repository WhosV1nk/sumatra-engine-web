"use client";

import { useApp } from "@/lib/store";
import { DAMAGE_META, OCCUPANT_META } from "@/lib/status";
import type { DamageAssessment, DamageCategory, OccupantAssessment, SeatId } from "@/lib/types";

const SEAT_LABEL: Record<SeatId, string> = {
  driver: "Driver",
  front_passenger: "Front passenger",
  rear_left: "Rear left",
  rear_right: "Rear right",
};
const ORDER: DamageCategory[] = ["severe", "moderate", "minor"];

export function Tile({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-md border border-line bg-surface-elevated/40 px-3 py-2">
      <div className="text-[10px] tracking-[0.12em] text-fg-3 uppercase">{label}</div>
      <div className="num mt-0.5 text-lg">
        {value}
        {unit && <span className="ml-1 text-[11px] text-fg-3">{unit}</span>}
      </div>
    </div>
  );
}

/** PRD §13.7 damage estimates, worst first. Optionally greyed out before they apply (replay). */
export function DamageList({
  damage,
  pending = false,
  onSelect,
  selectedId,
}: {
  damage: DamageAssessment[];
  pending?: boolean;
  onSelect?: (componentId: string) => void;
  selectedId?: string | null;
}) {
  const components = useApp((s) => s.components);
  const nameOf = (id: string) => components.find((c) => c.component_id === id)?.name ?? id;
  const damaged = damage
    .filter((d) => d.category !== "none")
    .sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category) || b.severity - a.severity);
  return (
    <div>
      {pending && (
        <p className="mb-2 rounded border border-line bg-surface-elevated/60 px-2 py-1 text-[11px] text-fg-3">
          Pre-event: damage estimates apply from t = 0.
        </p>
      )}
      {damaged.length ? (
        <ul className={`space-y-1 ${pending ? "opacity-40" : ""}`}>
          {damaged.map((d) => (
            <li key={d.component_id}>
              <button
                onClick={() => onSelect?.(d.component_id)}
                title={d.explanation}
                aria-pressed={selectedId === d.component_id}
                className={`flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] ${
                  selectedId === d.component_id
                    ? "bg-surface-elevated"
                    : "bg-surface-elevated/50 hover:bg-surface-elevated"
                }`}
              >
                <span className="flex-1">{nameOf(d.component_id)}</span>
                <span className="text-[10px] text-fg-3">{d.zone}</span>
                <span
                  className="w-20 rounded border px-1.5 py-px text-center text-[11px] font-medium"
                  style={{
                    color: DAMAGE_META[d.category].hex,
                    borderColor: `${DAMAGE_META[d.category].hex}55`,
                  }}
                >
                  {DAMAGE_META[d.category].label}
                </span>
                <span className="num w-10 text-right text-[11px] text-fg-3">
                  {Math.round(d.confidence * 100)}%
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12px] text-fg-3">No components above the minor-damage threshold.</p>
      )}
      <p className="mt-2 text-[11px] text-fg-3">
        Scenario-based estimates (zone × measured intensity), not a structural calculation. Percent =
        confidence.
      </p>
    </div>
  );
}

/** PRD §5.10: occupancy, belt state, assessment state and uncertainty, never a diagnosis. */
export function PassengerGrid({ occupants }: { occupants: OccupantAssessment[] }) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        {occupants.map((o) => {
          const meta = OCCUPANT_META[o.assessment];
          return (
            <div key={o.seat_id} className="rounded-md border p-2.5" style={{ borderColor: `${meta.hex}55` }}>
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="font-medium">{SEAT_LABEL[o.seat_id]}</span>
                <span className="text-[10px] text-fg-3">{o.occupancy}</span>
              </div>
              <div className="mt-1 text-[11px] font-medium" style={{ color: meta.hex }}>
                {meta.label}
              </div>
              <p className="mt-1 text-[11px] leading-snug text-fg-2">{o.message}</p>
              {o.occupancy === "occupied" && (
                <p className="num mt-1 text-[10px] text-fg-3">
                  belt {o.seatbelt}
                  {o.evidence.impact_side ? ` · ${o.evidence.impact_side} side` : ""} · confidence{" "}
                  {Math.round(o.confidence * 100)}%
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-fg-3">
        Derived from simulated occupancy, belt state and crash dynamics. Not a medical assessment.
      </p>
    </div>
  );
}
