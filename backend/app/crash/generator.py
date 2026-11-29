"""Deterministic crash scenario generator (PRD §5.7 "V1 crash model", §13.6).

Produces coherent 100 Hz signals for one scenario: pre-event driving (optional
manoeuvre), an impact pulse or rollover sequence, and post-event motion to rest.
All sensors derive from one kinematic state, so speed, wheel speeds, the
acceleration pulse, rotation and position agree with each other.

Impact pulses are haversine (sin²) shapes: for duration T and velocity change
Δv the peak is A = 2·Δv / T. This is a plausibility model for demonstration:
it is not crash physics, and the 3D animation built on it is not evidence of
real crash behaviour.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass

from ..schemas import CrashConfig, CrashScenarioType, Maneuver
from .model import crash_model

G = 9.81
WHEELBASE_M = 2.7
TRACK_M = 1.56
STEERING_RATIO = 15.0
SEATS = ("driver", "front_passenger", "rear_left", "rear_right")


@dataclass
class PoseSample:
    t: float
    x: float
    y: float
    heading_deg: float
    roll_deg: float
    pitch_deg: float
    speed_kmh: float


@dataclass
class CrashRun:
    config: CrashConfig
    dt: float
    t: list[float]  # scenario seconds
    samples: list[dict]  # sensor_id -> value per step
    poses: list[PoseSample]
    impact_t: float  # configured impact time (scenario seconds)


def _haversine(tau: float, duration: float) -> float:
    """Unit-peak sin² pulse on [0, duration]."""
    if tau < 0 or tau > duration:
        return 0.0
    return math.sin(math.pi * tau / duration) ** 2


def generate(cfg: CrashConfig) -> CrashRun:
    m = crash_model()
    rng = random.Random(cfg.seed)
    dt = 1.0 / m["sample_rate_hz"]
    T_imp = cfg.pre_event_s
    total = cfg.pre_event_s + cfg.post_event_s
    n = round(total / dt)
    sev = cfg.severity.value
    sf = m["pulse"]["severity_factor"][sev]
    e = m["pulse"]["restitution"]
    kind = cfg.scenario_type

    # --- scenario pulse definition ---------------------------------------------------
    v0 = cfg.vehicle_speed_kmh / 3.6
    pulse_T = m["pulse"]["duration_s"][sev]
    if kind == CrashScenarioType.side_impact:
        pulse_T = m["pulse"]["side_duration_s"][sev]
    side_sign = 1.0 if cfg.impact_direction == "right" else -1.0  # struck right -> pushed left (+y)
    offset_sign = {"left_offset": 1.0, "right_offset": -1.0}.get(cfg.impact_location or "", 0.0)

    # rollover parameters
    ro = m["rollover"]
    roll_total = ro["total_roll_deg"][sev]
    roll_rate = ro["roll_rate_dps"][sev]
    roll_dir = 1.0 if cfg.impact_direction == "right" else -1.0
    trip_T = 0.3

    # --- state -------------------------------------------------------------------------
    x = y = 0.0
    heading = 0.0  # rad, CCW positive
    v = v0  # longitudinal m/s
    vy = 0.0  # lateral slide m/s (+ = left)
    yaw_rate = 0.0  # rad/s
    steer = 0.0  # steering-wheel deg
    roll = 0.0  # deg (+ = right side down)
    roll_rate_now = 0.0
    pitch = 0.0
    pitch_prev = 0.0
    roll_prev = 0.0
    next_contact = 90.0  # rollover: ground contact at every 90° of roll
    contact_t: float | None = None
    impact_dv = 0.0
    impact_applied = False
    stalled = False
    lat0, lon0 = 48.1374, 11.5755

    # pre-compute Δv for the impact types (m/s)
    if kind == CrashScenarioType.front_impact:
        impact_dv = -1.0  # computed at impact from the actual speed then
    elif kind == CrashScenarioType.rear_impact:
        closing = (cfg.other_vehicle_speed_kmh - cfg.vehicle_speed_kmh) / 3.6
        impact_dv = closing * m["pulse"]["rear_mass_ratio"] * (1 + e) * sf
    elif kind == CrashScenarioType.side_impact:
        impact_dv = cfg.other_vehicle_speed_kmh / 3.6 * m["pulse"]["side_mass_ratio"] * (1 + e) * sf

    t_list: list[float] = []
    samples: list[dict] = []
    poses: list[PoseSample] = []

    for i in range(n):
        t = round((i + 1) * dt, 6)
        tau = t - T_imp  # time since configured impact
        ax = 0.0  # longitudinal accel (body)
        ay = 0.0  # lateral accel (body, + left)
        az_extra = 0.0
        brake = 0.0

        # ---------- pre-event ----------
        if tau < 0:
            in_manoeuvre = tau >= -1.5
            if kind == CrashScenarioType.rollover and tau >= -trip_T:
                pass  # trip handled below
            elif in_manoeuvre and cfg.maneuver == Maneuver.brake and v > 0:
                ax = -7.0
                brake = 90.0
            elif in_manoeuvre and cfg.maneuver in (Maneuver.swerve_left, Maneuver.swerve_right):
                target = 120.0 if cfg.maneuver == Maneuver.swerve_left else -120.0
                steer += max(-400 * dt, min(400 * dt, target - steer))
            if kind == CrashScenarioType.rollover and tau >= -trip_T:
                # tripping: hard lateral deceleration just before the roll begins
                ay = -roll_dir * ro["trip_decel_g"] * G * _haversine(tau + trip_T, trip_T)
                ax = -2.0
            yaw_rate = v * math.tan(math.radians(steer / STEERING_RATIO)) / WHEELBASE_M

        # ---------- impact / event ----------
        else:
            if kind in (CrashScenarioType.front_impact, CrashScenarioType.rear_impact, CrashScenarioType.side_impact):
                if not impact_applied:
                    if kind == CrashScenarioType.front_impact:
                        impact_dv = v * (1 + e) * sf
                    impact_applied = True
                    steer = 0.0
                A = 2 * impact_dv / pulse_T
                p = A * _haversine(tau, pulse_T)
                if kind == CrashScenarioType.front_impact:
                    ax = -p
                    ay = 0.15 * p * offset_sign
                    yaw_rate += 0.15 * impact_dv * offset_sign * _haversine(tau, pulse_T) * dt / (pulse_T / 2)
                    az_extra = 0.1 * p * _haversine(tau, pulse_T)
                    pitch = -2.5 * sf * _haversine(tau, pulse_T * 3)
                elif kind == CrashScenarioType.rear_impact:
                    ax = p
                    ay = -0.15 * p * offset_sign
                    yaw_rate -= 0.15 * impact_dv * offset_sign * _haversine(tau, pulse_T) * dt / (pulse_T / 2)
                    pitch = 2.0 * sf * _haversine(tau, pulse_T * 3)
                else:  # side
                    ay = side_sign * p
                    loc = {"front": 1.0, "center": 0.0, "rear": -1.0}[cfg.impact_location or "center"]
                    # struck at the front on the left pushes the nose right (clockwise, negative yaw)
                    yaw_rate += -side_sign * -loc * 0.3 * impact_dv * _haversine(tau, pulse_T) * dt / (pulse_T / 2)
                    vy += ay * dt
                    roll = 4.0 * sf * side_sign * -1 * _haversine(tau, pulse_T * 4)
            else:  # rollover
                roll_progress = abs(roll)
                if roll_progress < roll_total:
                    roll_rate_now = roll_rate * min(1.0, tau / 0.15)  # spin up over 150 ms
                    roll += roll_dir * roll_rate_now * dt
                    if abs(roll) > roll_total:
                        roll = roll_dir * roll_total
                else:
                    roll_rate_now = 0.0
                # ground contact pulse (80 ms) each time the roll passes a multiple of 90°
                if abs(roll) >= next_contact - 1e-9:
                    contact_t = tau
                    next_contact += 90.0
                contact = 0.0
                if contact_t is not None:
                    contact = ro["contact_peak_g"][sev] * G * _haversine(tau - contact_t, 0.08)
                az_extra = contact
                ay = -roll_dir * 0.5 * contact
                ax = -6.0 if v > 0 else 0.0

            # post-impact deceleration to rest (after the pulse / during the slide)
            settle_start = pulse_T if kind != CrashScenarioType.rollover else 0.0
            if tau > settle_start:
                decel = m["post_event_decel_ms2"]
                if kind != CrashScenarioType.rollover:
                    ax = -math.copysign(min(decel, abs(v) / dt), v) if abs(v) > 1e-6 else 0.0
                vy -= math.copysign(min(decel * dt, abs(vy)), vy) if abs(vy) > 1e-6 else 0.0
                yaw_rate *= math.exp(-dt / 0.5)
                brake = 50.0 if abs(v) > 0.1 else 0.0
            if not stalled and (cfg.severity.value != "low" or kind == CrashScenarioType.rollover):
                stalled = tau > 0.2

        # ---------- integrate ----------
        v += ax * dt
        if kind == CrashScenarioType.rollover and tau >= 0 and v < 0:
            v = 0.0
        heading += yaw_rate * dt
        x += (v * math.cos(heading) - vy * math.sin(heading)) * dt
        y += (v * math.sin(heading) + vy * math.cos(heading)) * dt
        pitch_rate = (pitch - pitch_prev) / dt
        pitch_prev = pitch
        roll_rate_sensor = (roll - roll_prev) / dt
        roll_prev = roll

        # ---------- sensors ----------
        n_ = rng.gauss
        roll_rad, pitch_rad = math.radians(roll), math.radians(pitch)
        speed_kmh = math.hypot(v, vy) * 3.6
        airborne = kind == CrashScenarioType.rollover and abs(roll) % 360 > 30 and abs(roll) % 360 < 330
        half = yaw_rate * TRACK_M / 2 * 3.6
        wheel = 0.0 if airborne else abs(v) * 3.6
        if tau < 0:
            batt_v = 14.1
        elif tau < 0.25 and cfg.severity.value != "low":
            batt_v = 11.6
        else:
            batt_v = 12.4 if stalled else 14.0

        values = {
            "sensor.accel.x": ax + G * math.sin(pitch_rad) + n_(0, 0.05),
            "sensor.accel.y": ay + G * math.sin(roll_rad) + n_(0, 0.05),
            "sensor.accel.z": G * math.cos(roll_rad) * math.cos(pitch_rad) + az_extra + n_(0, 0.05),
            "sensor.gyro.x": roll_rate_sensor + n_(0, 0.1),
            "sensor.gyro.y": pitch_rate + n_(0, 0.1),
            "sensor.gyro.z": math.degrees(yaw_rate) + n_(0, 0.1),
            "sensor.vehicle_speed": speed_kmh + (n_(0, 0.1) if speed_kmh > 0.5 else 0.0),
            "sensor.wheel_speed.fl": max(0.0, wheel - half + (n_(0, 0.1) if wheel else 0.0)),
            "sensor.wheel_speed.fr": max(0.0, wheel + half + (n_(0, 0.1) if wheel else 0.0)),
            "sensor.wheel_speed.rl": max(0.0, wheel - half + (n_(0, 0.1) if wheel else 0.0)),
            "sensor.wheel_speed.rr": max(0.0, wheel + half + (n_(0, 0.1) if wheel else 0.0)),
            "sensor.suspension_vibration": 0.15 + 0.012 * speed_kmh + abs(n_(0, 0.03)) + (abs(az_extra) * 0.05),
            "sensor.engine_temp": 90.0 + n_(0, 0.05),
            "sensor.battery_voltage": batt_v + n_(0, 0.02),
            "sensor.battery_temp": 25.0 + n_(0, 0.03),
            "sensor.brake_input": brake,
            "sensor.steering_input": steer + n_(0, 0.2),
            "sensor.seat_occupancy": {s: "occupied" if cfg.occupancy[s] else "unoccupied" for s in SEATS},
            "sensor.seat_belt": {
                s: (None if cfg.seatbelts[s].value == "unknown" else cfg.seatbelts[s].value == "fastened")
                for s in SEATS
            },
            "sensor.gps": {
                "lat": round(lat0 + y / 111_320.0, 7),
                "lon": round(lon0 + x / (111_320.0 * math.cos(math.radians(lat0))), 7),
            },
        }
        samples.append({k: round(val, 4) if isinstance(val, float) else val for k, val in values.items()})
        t_list.append(t)
        poses.append(
            PoseSample(
                t=t,
                x=round(x, 3),
                y=round(y, 3),
                heading_deg=round(math.degrees(heading), 2),
                roll_deg=round(roll, 2),
                pitch_deg=round(pitch, 2),
                speed_kmh=round(speed_kmh, 2),
            )
        )

    return CrashRun(config=cfg, dt=dt, t=t_list, samples=samples, poses=poses, impact_t=T_imp)
