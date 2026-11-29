"use client";

import type { BeltState, CrashConfig, CrashScenarioType, Scenario, SeatId } from "@/lib/types";

const SEATS: { id: SeatId; label: string }[] = [
  { id: "driver", label: "Driver" },
  { id: "front_passenger", label: "Front passenger" },
  { id: "rear_left", label: "Rear left" },
  { id: "rear_right", label: "Rear right" },
];

const LABEL: Record<string, string> = {
  front: "Front",
  rear: "Rear",
  left: "Left",
  right: "Right",
  center: "Center",
  left_offset: "Left offset",
  right_offset: "Right offset",
  none: "None",
  brake: "Hard braking",
  swerve_left: "Swerve left",
  swerve_right: "Swerve right",
};

function Seg<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: T[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap rounded-md border border-line p-0.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o)}
          aria-pressed={value === o}
          className={`rounded px-2.5 py-1 text-[12px] disabled:opacity-50 ${
            value === o ? "bg-surface-elevated text-fg" : "text-fg-2 hover:text-fg"
          }`}
        >
          {LABEL[o] ?? o}
        </button>
      ))}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">{label}</span>
        {hint && <span className="text-[11px] text-fg-3">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Slider({
  value,
  min,
  max,
  step,
  unit,
  onChange,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 accent-[#7aa2c8]"
      />
      <span className="num w-20 text-right text-[13px]">
        {value} {unit}
      </span>
    </div>
  );
}

export function ConfigForm({
  scenarios,
  config,
  onChange,
  disabled,
}: {
  scenarios: Scenario[];
  config: CrashConfig;
  onChange: (c: CrashConfig) => void;
  disabled?: boolean;
}) {
  const crashScenarios = scenarios.filter((s) => s.mode === "collision");
  const current = crashScenarios.find((s) => s.scenario_type === config.scenario_type);
  const set = (patch: Partial<CrashConfig>) => onChange({ ...config, ...patch });
  const selectType = (t: CrashScenarioType) => {
    const d = crashScenarios.find((s) => s.scenario_type === t)?.defaults;
    if (!d) return;
    // keep the operator's cabin setup and seed across scenario switches
    onChange({ ...d, occupancy: config.occupancy, seatbelts: config.seatbelts, seed: config.seed });
  };
  const usesOther = config.scenario_type === "side_impact" || config.scenario_type === "rear_impact";

  return (
    <fieldset disabled={disabled} className="space-y-5">
      <Row label="Scenario">
        <div className="grid grid-cols-2 gap-2">
          {crashScenarios.map((s) => {
            const active = s.scenario_type === config.scenario_type;
            return (
              <button
                key={s.scenario_id}
                type="button"
                onClick={() => s.scenario_type && selectType(s.scenario_type)}
                aria-pressed={active}
                className={`rounded-md border px-3 py-2 text-left disabled:opacity-50 ${
                  active
                    ? "border-accent/60 bg-accent/10"
                    : "border-line bg-surface-elevated/40 hover:border-line-strong"
                }`}
              >
                <div className="text-[13px] font-medium">{s.name}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-fg-3">{s.description}</div>
              </button>
            );
          })}
        </div>
      </Row>

      <Row label="Vehicle speed" hint="before the event">
        <Slider
          value={config.vehicle_speed_kmh}
          min={0}
          max={150}
          step={5}
          unit="km/h"
          onChange={(v) => set({ vehicle_speed_kmh: v })}
        />
      </Row>

      {usesOther && (
        <Row label="Striking vehicle speed">
          <Slider
            value={config.other_vehicle_speed_kmh}
            min={0}
            max={150}
            step={5}
            unit="km/h"
            onChange={(v) => set({ other_vehicle_speed_kmh: v })}
          />
        </Row>
      )}

      <div className="grid grid-cols-2 gap-4">
        <Row label={config.scenario_type === "rollover" ? "Roll direction" : "Impact direction"}>
          <Seg
            options={current?.directions ?? ["front"]}
            value={config.impact_direction ?? ""}
            onChange={(v) => set({ impact_direction: v })}
          />
        </Row>
        <Row label="Impact location">
          <Seg
            options={current?.locations ?? ["center"]}
            value={config.impact_location ?? "center"}
            onChange={(v) => set({ impact_location: v })}
          />
        </Row>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Row label="Severity">
          <Seg
            options={["low", "medium", "high"] as const as unknown as ("low" | "medium" | "high")[]}
            value={config.severity}
            onChange={(v) => set({ severity: v })}
          />
        </Row>
        <Row label="Pre-impact manoeuvre">
          <select
            value={config.maneuver}
            onChange={(e) => set({ maneuver: e.target.value as CrashConfig["maneuver"] })}
            className="w-full rounded border border-line bg-surface-elevated px-2 py-1.5 text-[12px]"
          >
            {(["none", "brake", "swerve_left", "swerve_right"] as const).map((m) => (
              <option key={m} value={m}>
                {LABEL[m]}
              </option>
            ))}
          </select>
        </Row>
      </div>

      <Row label="Pre-event duration">
        <Slider
          value={config.pre_event_s}
          min={2}
          max={10}
          step={1}
          unit="s"
          onChange={(v) => set({ pre_event_s: v })}
        />
      </Row>

      <Row label="Occupancy" hint="simulated cabin sensors">
        <div className="grid grid-cols-2 gap-2">
          {SEATS.map((seat) => {
            const occ = config.occupancy[seat.id];
            return (
              <div
                key={seat.id}
                className={`rounded-md border px-2.5 py-2 ${occ ? "border-accent/40 bg-accent/5" : "border-line"}`}
              >
                <label className="flex items-center gap-2 text-[12px]">
                  <input
                    type="checkbox"
                    checked={occ}
                    onChange={(e) =>
                      set({
                        occupancy: { ...config.occupancy, [seat.id]: e.target.checked },
                        seatbelts: {
                          ...config.seatbelts,
                          [seat.id]: e.target.checked ? "fastened" : "unknown",
                        },
                      })
                    }
                    className="accent-[#7aa2c8]"
                  />
                  {seat.label}
                </label>
                {occ && (
                  <select
                    value={config.seatbelts[seat.id]}
                    onChange={(e) =>
                      set({ seatbelts: { ...config.seatbelts, [seat.id]: e.target.value as BeltState } })
                    }
                    aria-label={`${seat.label} seat belt`}
                    className="mt-1.5 w-full rounded border border-line bg-surface-elevated px-1.5 py-1 text-[11px]"
                  >
                    <option value="fastened">Belt fastened</option>
                    <option value="unfastened">Belt unfastened</option>
                    <option value="unknown">Belt state unknown</option>
                  </select>
                )}
              </div>
            );
          })}
        </div>
      </Row>

      <Row label="Seed" hint="same config + seed = same output">
        <input
          type="number"
          min={0}
          value={config.seed}
          onChange={(e) => set({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
          className="num w-32 rounded border border-line bg-surface-elevated px-2 py-1.5 text-[12px]"
        />
      </Row>
    </fieldset>
  );
}
