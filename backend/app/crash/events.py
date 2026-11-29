"""Event engine (PRD §5.7 steps 5–6, §13.6): detect the event from the signals.

The impact time is *detected* from the generated accelerometer/gyro data rather
than taken from the configuration, as a real event engine would have to:
  impact   resultant horizontal acceleration > threshold for >= N samples
  rollover roll rate > threshold for >= duration
Event zero (t = 0 on the incident clock) is the earlier of the two.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from ..schemas import CrashMetrics, IncidentEvent
from .generator import CrashRun, G
from .model import crash_model


@dataclass
class Detection:
    zero_idx: int
    zero_t: float  # scenario seconds
    kind: str  # impact_detected | rollover_detected
    peak_idx: int
    peak_g: float
    pulse_start_idx: int
    pulse_end_idx: int
    delta_v_kmh: float
    max_roll_deg: float
    rest_idx: int | None
    maneuver_idx: int | None


class NoEventDetected(Exception):
    pass


def _horizontal(sample: dict) -> float:
    return math.hypot(sample["sensor.accel.x"], sample["sensor.accel.y"])


def detect(run: CrashRun) -> Detection:
    cfg = crash_model()["detection"]
    s, dt = run.samples, run.dt
    thr = cfg["impact_threshold_g"] * G
    need = cfg["impact_min_samples"]

    impact_idx = None
    streak = 0
    for i, smp in enumerate(s):
        streak = streak + 1 if _horizontal(smp) > thr else 0
        if streak >= need:
            impact_idx = i - need + 1
            break

    roll_idx = None
    roll_need = max(1, round(cfg["roll_min_duration_s"] / dt))
    streak = 0
    for i, smp in enumerate(s):
        streak = streak + 1 if abs(smp["sensor.gyro.x"]) > cfg["roll_rate_threshold_dps"] else 0
        if streak >= roll_need:
            roll_idx = i - roll_need + 1
            break

    candidates = [(i, k) for i, k in ((impact_idx, "impact_detected"), (roll_idx, "rollover_detected")) if i is not None]
    if not candidates:
        peak = max(_horizontal(smp) for smp in s) / G
        raise NoEventDetected(
            f"No event detected: peak horizontal acceleration {peak:.1f} g stayed below the "
            f"{cfg['impact_threshold_g']:g} g detection threshold, and no rollover signature was found."
        )
    zero_idx, kind = min(candidates)

    # pulse window: contiguous samples around the first impact above 1 g (impacts only)
    search_from = impact_idx if impact_idx is not None else zero_idx
    peak_idx = max(range(search_from, min(len(s), search_from + round(0.5 / dt))), key=lambda i: _horizontal(s[i]))
    a, b = peak_idx, peak_idx
    while a > 0 and _horizontal(s[a - 1]) > G:
        a -= 1
    while b < len(s) - 1 and _horizontal(s[b + 1]) > G:
        b += 1
    dvx = sum(s[i]["sensor.accel.x"] for i in range(a, b + 1)) * dt
    dvy = sum(s[i]["sensor.accel.y"] for i in range(a, b + 1)) * dt
    delta_v = math.hypot(dvx, dvy) * 3.6 if impact_idx is not None else 0.0

    roll = 0.0
    max_roll = 0.0
    for smp in s:
        roll += smp["sensor.gyro.x"] * dt
        max_roll = max(max_roll, abs(roll))

    rest_idx = None
    hold = round(cfg["rest_hold_s"] / dt)
    for i in range(zero_idx, len(s) - hold):
        if all(s[j]["sensor.vehicle_speed"] < cfg["rest_speed_kmh"] for j in range(i, i + hold)):
            rest_idx = i
            break

    maneuver_idx = None
    for i in range(max(0, zero_idx - round(0.2 / dt))):  # pre-event only
        if s[i]["sensor.brake_input"] > 30 or abs(s[i]["sensor.steering_input"]) > 30:
            maneuver_idx = i
            break

    return Detection(
        zero_idx=zero_idx,
        zero_t=run.t[zero_idx],
        kind=kind,
        peak_idx=peak_idx,
        peak_g=_horizontal(s[peak_idx]) / G if impact_idx is not None else max(abs(x["sensor.accel.z"]) for x in s) / G,
        pulse_start_idx=a,
        pulse_end_idx=b,
        delta_v_kmh=delta_v,
        max_roll_deg=max_roll,
        rest_idx=rest_idx,
        maneuver_idx=maneuver_idx,
    )


def metrics(run: CrashRun, d: Detection) -> CrashMetrics:
    ms = lambda i: round((run.t[i] - d.zero_t) * 1000)
    return CrashMetrics(
        event_zero_scenario_t=d.zero_t,
        speed_at_impact_kmh=round(run.samples[max(0, d.zero_idx - 1)]["sensor.vehicle_speed"], 1),
        delta_v_kmh=round(d.delta_v_kmh, 1),
        peak_accel_g=round(d.peak_g, 1),
        peak_offset_ms=ms(d.peak_idx),
        pulse_duration_ms=round((d.pulse_end_idx - d.pulse_start_idx + 1) * run.dt * 1000),
        max_roll_deg=round(d.max_roll_deg, 1),
        rest_offset_ms=ms(d.rest_idx) if d.rest_idx is not None else None,
    )


def timeline(run: CrashRun, d: Detection, incident_id: str) -> list[IncidentEvent]:
    ms = lambda i: round((run.t[i] - d.zero_t) * 1000)
    cfg = run.config
    events: list[tuple[int, str, str, dict]] = [
        (round(-d.zero_t * 1000), "scenario_start", "Scenario start", {"scenario": cfg.scenario_type.value}),
    ]
    if d.maneuver_idx is not None:
        events.append((ms(d.maneuver_idx), "maneuver_detected", f"Pre-impact manoeuvre ({cfg.maneuver.value})", {}))
    label = "Impact detected" if d.kind == "impact_detected" else "Rollover detected"
    events.append((0, d.kind, label, {"scenario": cfg.scenario_type.value}))
    if d.kind == "rollover_detected":
        if d.delta_v_kmh > 0:
            events.append(
                (ms(d.peak_idx), "ground_contact_peak", f"Ground-contact peak {d.peak_g:.1f} g",
                 {"peak_g": round(d.peak_g, 2)})
            )
    elif d.kind == "impact_detected":
        events.append(
            (ms(d.peak_idx), "peak_acceleration", f"Peak acceleration {d.peak_g:.1f} g", {"peak_g": round(d.peak_g, 2)})
        )
        events.append(
            (ms(d.pulse_end_idx), "pulse_end", f"Pulse end (Δv {d.delta_v_kmh:.1f} km/h)",
             {"delta_v_kmh": round(d.delta_v_kmh, 2)})
        )
    if d.max_roll_deg >= 45:
        events.append(
            (ms(d.zero_idx) + round(d.max_roll_deg / max(1.0, abs(run.samples[d.zero_idx + 20]["sensor.gyro.x"])) * 1000),
             "max_roll", f"Roll completed ({d.max_roll_deg:.0f}°)", {"max_roll_deg": round(d.max_roll_deg, 1)})
        )
    if d.rest_idx is not None:
        events.append((ms(d.rest_idx), "vehicle_at_rest", "Vehicle at rest", {}))
        events.append((ms(d.rest_idx) + 500, "post_event_state", "Post-event state", {}))
    events.append((round((run.t[-1] - d.zero_t) * 1000), "assessment_generated", "Assessments generated", {}))
    events.sort(key=lambda e: e[0])
    return [
        IncidentEvent(event_id=f"EV-{i + 1:04d}", incident_id=incident_id, timestamp_offset_ms=off, type=typ, label=lab, data=data)
        for i, (off, typ, lab, data) in enumerate(events)
    ]
