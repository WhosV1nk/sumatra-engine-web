"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/lib/api";
import { useApp } from "@/lib/store";
import { DAMAGE_META, OCCUPANT_META } from "@/lib/status";
import { SimBadge } from "@/components/ui/SimBadge";
import type { DamageCategory, Incident, IncidentSignals, SeatId } from "@/lib/types";

const G = 9.81;
const SEAT_LABEL: Record<SeatId, string> = {
  driver: "Driver",
  front_passenger: "Front passenger",
  rear_left: "Rear left",
  rear_right: "Rear right",
};
const SEV_HEX = { low: "#d6b33a", medium: "#e0823d", high: "#e5534b" } as const;

function Tile({ label, value, unit }: { label: string; value: string; unit?: string }) {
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

/** Acceleration around event zero (in g), from the stored replay signals. */
function PulseChart({ incident }: { incident: Incident }) {
  const [sig, setSig] = useState<IncidentSignals | null>(null);
  const rollover = incident.classification === "rollover";
  useEffect(() => {
    let alive = true;
    const ids = rollover
      ? ["sensor.accel.y", "sensor.accel.z", "sensor.gyro.x"]
      : ["sensor.accel.x", "sensor.accel.y", "sensor.vehicle_speed"];
    api
      .incidentSignals(incident.incident_id, ids, -500, rollover ? 2500 : 1000)
      .then((s) => alive && setSig(s))
      .catch(() => alive && setSig(null));
    return () => {
      alive = false;
    };
  }, [incident.incident_id, rollover]);

  const rows = useMemo(() => {
    if (!sig) return [];
    return sig.t.map((t, i) => {
      const row: Record<string, number> = { t: Math.round(t * 1000) };
      for (const [id, vals] of Object.entries(sig.sensors)) {
        const v = vals[i];
        if (typeof v !== "number") continue;
        row[id] = id.startsWith("sensor.accel") ? v / G : id === "sensor.gyro.x" ? v / 100 : v / 10;
      }
      return row;
    });
  }, [sig]);

  if (!sig) return <div className="h-48 animate-pulse rounded bg-surface-elevated" />;
  const series = rollover
    ? [
        { id: "sensor.accel.y", name: "accel Y (g)", color: "#7aa2c8" },
        { id: "sensor.accel.z", name: "accel Z (g)", color: "#a78bdb" },
        { id: "sensor.gyro.x", name: "roll rate (×100 °/s)", color: "#e0823d" },
      ]
    : [
        { id: "sensor.accel.x", name: "accel X (g)", color: "#7aa2c8" },
        { id: "sensor.accel.y", name: "accel Y (g)", color: "#a78bdb" },
        { id: "sensor.vehicle_speed", name: "speed (×10 km/h)", color: "#3fb950" },
      ];
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#1f242c" vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => `${t} ms`}
            stroke="#5d6570"
            tick={{ fontSize: 10 }}
            tickLine={false}
            minTickGap={30}
          />
          <YAxis width={40} stroke="#5d6570" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
          <ReferenceLine
            x={0}
            stroke="#e5534b"
            strokeDasharray="4 3"
            label={{ value: "t = 0", fill: "#e5534b", fontSize: 10, position: "insideTopRight" }}
          />
          <Tooltip
            isAnimationActive={false}
            contentStyle={{
              background: "#1b1f26",
              border: "1px solid #333a45",
              borderRadius: 6,
              fontSize: 11,
            }}
            labelFormatter={(t) => `${t} ms`}
            formatter={(v, n) => [Number(v).toFixed(2), String(n)]}
          />
          <Legend wrapperStyle={{ fontSize: 10, color: "#8b939e" }} iconSize={8} />
          {series.map((s) => (
            <Line
              key={s.id}
              dataKey={s.id}
              name={s.name}
              stroke={s.color}
              strokeWidth={1.3}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function IncidentResult({ incident }: { incident: Incident }) {
  const router = useRouter();
  const components = useApp((s) => s.components);
  const setOverlay = useApp((s) => s.setOverlay);
  const selectComponent = useApp((s) => s.selectComponent);
  const nameOf = (id: string) => components.find((c) => c.component_id === id)?.name ?? id;
  const m = incident.metrics;
  const rollover = incident.classification === "rollover";
  const order: DamageCategory[] = ["severe", "moderate", "minor"];
  const damaged = incident.damage
    .filter((d) => d.category !== "none")
    .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || b.severity - a.severity);

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="num text-[13px] font-medium">{incident.incident_id}</span>
          <span
            className="rounded border px-1.5 py-px text-[11px] font-medium capitalize"
            style={{
              color: SEV_HEX[incident.severity],
              borderColor: `${SEV_HEX[incident.severity]}55`,
              background: `${SEV_HEX[incident.severity]}14`,
            }}
          >
            {incident.severity} severity
          </span>
          <span className="text-[12px] text-fg-2">{incident.classification.replace("_", " ")}</span>
          <span className="rounded border border-accent/40 px-1.5 py-px text-[10px] text-accent uppercase">
            {incident.status.replace("_", " ")}
          </span>
          <span className="ml-auto">
            <SimBadge />
          </span>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed">{incident.summary}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 lg:grid-cols-6">
          <Tile label="Speed at t=0" value={m.speed_at_impact_kmh.toFixed(0)} unit="km/h" />
          {rollover ? (
            <Tile label="Max roll" value={m.max_roll_deg.toFixed(0)} unit="°" />
          ) : (
            <Tile label="Δv (measured)" value={m.delta_v_kmh.toFixed(1)} unit="km/h" />
          )}
          <Tile label="Peak accel" value={m.peak_accel_g.toFixed(1)} unit="g" />
          <Tile label="Pulse" value={String(m.pulse_duration_ms)} unit="ms" />
          <Tile
            label="At rest"
            value={m.rest_offset_ms !== null ? (m.rest_offset_ms / 1000).toFixed(2) : "—"}
            unit="s"
          />
          <Tile label="Seed" value={String(incident.seed)} />
        </div>
        <div className="mt-4">
          <PulseChart incident={incident} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={() => {
              setOverlay("damage");
              selectComponent(damaged[0]?.component_id ?? null);
              router.push("/twin");
            }}
            className="rounded-md border border-accent/50 bg-accent/10 px-3 py-1.5 text-[12px] text-accent hover:bg-accent/20"
          >
            View damage on twin →
          </button>
          <span className="self-center text-[11px] text-fg-3">
            Full incident analysis and replay arrive in Milestone 6.
          </span>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-line bg-surface p-4">
          <h3 className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
            Damage assessment · {damaged.length} components
          </h3>
          {damaged.length ? (
            <ul className="space-y-1">
              {damaged.map((d) => (
                <li
                  key={d.component_id}
                  className="rounded bg-surface-elevated/50 px-2.5 py-1.5"
                  title={d.explanation}
                >
                  <div className="flex items-center gap-2 text-[12px]">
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
                  </div>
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
        </section>

        <section className="rounded-lg border border-line bg-surface p-4">
          <h3 className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
            Passenger assessment
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {incident.occupants.map((o) => {
              const meta = OCCUPANT_META[o.assessment];
              return (
                <div
                  key={o.seat_id}
                  className="rounded-md border border-line p-2.5"
                  style={{ borderColor: `${meta.hex}55` }}
                >
                  <div className="flex items-center justify-between text-[12px]">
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
        </section>
      </div>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h3 className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">
          Event timeline
        </h3>
        <ol className="space-y-1">
          {incident.timeline.map((e) => (
            <li key={e.event_id} className="flex items-center gap-3 text-[12px]">
              <span
                className={`num w-20 text-right ${e.timestamp_offset_ms === 0 ? "text-critical" : "text-fg-3"}`}
              >
                {e.timestamp_offset_ms > 0 ? "+" : ""}
                {e.timestamp_offset_ms} ms
              </span>
              <span className={e.timestamp_offset_ms === 0 ? "font-medium" : ""}>{e.label}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[11px] leading-relaxed text-fg-3">{incident.uncertainty}</p>
      </section>
    </div>
  );
}
