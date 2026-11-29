import { describe, expect, it } from "vitest";
import {
  advance,
  currentMarker,
  damageVisible,
  eventEnd,
  indexAt,
  nextMarker,
  phaseAt,
  phaseStart,
  poseAt,
  prevMarker,
  valueAt,
} from "./replay";
import type { IncidentEvent, ReplayData } from "./types";

const marker = (ms: number, type: string): IncidentEvent => ({
  event_id: `EV-${ms}`,
  incident_id: "INC-T",
  timestamp_offset_ms: ms,
  type,
  label: type,
  data: {},
});

const MARKERS = [
  marker(-5000, "scenario_start"),
  marker(0, "impact_detected"),
  marker(30, "peak_acceleration"),
  marker(800, "vehicle_at_rest"),
  marker(1300, "post_event_state"),
];

function data(): ReplayData {
  const t = [-1, -0.5, 0, 0.5, 1];
  return {
    incident_id: "INC-T",
    sample_rate_hz: 2,
    t,
    sensors: {
      "sensor.vehicle_speed": [60, 60, 30, 0, 0],
      "sensor.seat_belt": [
        { driver: true },
        { driver: true },
        { driver: true },
        { driver: true },
        { driver: true },
      ],
    },
    units: { "sensor.vehicle_speed": "km/h", "sensor.seat_belt": "bool" },
    poses: t.map((x, i) => ({
      t: x,
      x: i * 10,
      y: 0,
      heading_deg: i * 10,
      roll_deg: 0,
      pitch_deg: 0,
      speed_kmh: 60 - i * 15,
    })),
    markers: MARKERS,
    damage_applied_offset_ms: 0,
    damage: [],
    occupants: [],
  };
}

describe("indexAt", () => {
  const t = [-1, -0.5, 0, 0.5, 1];
  it("finds the sample at or before x", () => {
    expect(indexAt(t, -0.75)).toBe(0);
    expect(indexAt(t, 0)).toBe(2);
    expect(indexAt(t, 0.49)).toBe(2);
  });
  it("clamps outside the range", () => {
    expect(indexAt(t, -9)).toBe(0);
    expect(indexAt(t, 9)).toBe(4);
    expect(indexAt([], 1)).toBe(0);
  });
});

describe("interpolation", () => {
  it("interpolates pose and numeric sensors", () => {
    const d = data();
    expect(poseAt(d, -0.25).x).toBeCloseTo(15);
    expect(poseAt(d, -0.25).heading_deg).toBeCloseTo(15);
    expect(valueAt(d, "sensor.vehicle_speed", 0.25)).toBeCloseTo(15);
  });
  it("holds non-numeric values and returns undefined for unknown sensors", () => {
    const d = data();
    expect(valueAt(d, "sensor.seat_belt", 0.3)).toEqual({ driver: true });
    expect(valueAt(d, "sensor.nope", 0)).toBeUndefined();
  });
  it("is exact on sample times and clamps at the ends", () => {
    const d = data();
    expect(valueAt(d, "sensor.vehicle_speed", 0)).toBe(30);
    expect(poseAt(d, 5).x).toBe(40);
    expect(poseAt(d, -5).x).toBe(0);
  });
});

describe("phases", () => {
  it("splits pre-event / event / post-event on the shared clock", () => {
    expect(phaseAt(MARKERS, -0.01)).toBe("pre_event");
    expect(phaseAt(MARKERS, 0)).toBe("event");
    expect(phaseAt(MARKERS, 0.79)).toBe("event");
    expect(phaseAt(MARKERS, 0.8)).toBe("post_event");
  });
  it("defaults the event phase to 1 s without a rest marker", () => {
    expect(eventEnd([marker(0, "impact_detected")])).toBe(1);
  });
  it("jumps to phase starts", () => {
    expect(phaseStart("pre_event", MARKERS, -5)).toBe(-5);
    expect(phaseStart("event", MARKERS, -5)).toBe(-0.25);
    expect(phaseStart("post_event", MARKERS, -5)).toBe(0.8);
  });
});

describe("markers", () => {
  it("finds the current, next and previous markers", () => {
    expect(currentMarker(MARKERS, 0.01)?.type).toBe("impact_detected");
    expect(currentMarker(MARKERS, 0.03)?.type).toBe("peak_acceleration");
    expect(nextMarker(MARKERS, 0)?.type).toBe("peak_acceleration");
    expect(prevMarker(MARKERS, 0)?.type).toBe("scenario_start");
    expect(nextMarker(MARKERS, 2)).toBeUndefined();
    expect(currentMarker(MARKERS, -6)).toBeUndefined();
  });
});

describe("clock", () => {
  it("advances by wall time × speed and stops at the end", () => {
    expect(advance(0, 0.1, 0.5, -5, 5)).toEqual({ t: 0.05, ended: false });
    expect(advance(4.95, 0.1, 1, -5, 5)).toEqual({ t: 5, ended: true });
  });
  it("shows damage only after it was applied", () => {
    const d = data();
    expect(damageVisible(d, -0.001)).toBe(false);
    expect(damageVisible(d, 0)).toBe(true);
  });
});
