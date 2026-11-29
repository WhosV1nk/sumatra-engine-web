"""Deterministic normal-operation sensor simulator (PRD §13.3, Milestone 2).

Pure and I/O-free: the same seed and configuration produce the same sample
sequence, so it can be tested without the website (PRD Rule 8).

Signals are not independent random numbers. One vehicle-dynamics state
(speed, acceleration, steering, yaw) is integrated each tick and every sensor
is derived from it, so related signals agree: wheel speeds track vehicle speed
and split in turns, yaw rate follows steering and speed, brake input appears
when the vehicle decelerates, and suspension vibration grows with speed.

This is a plausibility model for demonstration, not a validated vehicle model.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Any

SIM_VERSION = "0.2.0"
G = 9.81

# Vehicle constants (illustrative mid-size car).
WHEELBASE_M = 2.7
TRACK_M = 1.56
STEERING_RATIO = 15.0
MAX_ACCEL = 2.5  # m/s²
MAX_DECEL = 6.0  # m/s², full brake (brake input 100 %)
NORMAL_DECEL = 4.0  # m/s², cap for normal-mode driving
JERK_LIMIT = 4.0  # m/s³
STEER_RATE = 90.0  # steering-wheel deg/s

SEATS = ("driver", "front_passenger", "rear_left", "rear_right")

SensorValue = float | bool | str | dict[str, Any] | None  # None = missing sample


@dataclass(frozen=True)
class FaultSpec:
    fault_id: str
    name: str
    description: str
    component_id: str
    sensor_ids: tuple[str, ...]
    one_shot: bool = False


# Simulated faults (PRD §13.2 "Anomaly" mode). Output faults modify sensor values
# after the random draws, so injecting one never changes the underlying driving
# sequence; `emergency_brake` is the exception: it changes vehicle dynamics.
FAULTS: dict[str, FaultSpec] = {
    f.fault_id: f
    for f in [
        FaultSpec("engine_overheat", "Engine overheating", "Cooling failure: engine temperature climbs 0.1 °C/s (6 °C/min) toward 120 °C.",
                  "powertrain.engine", ("sensor.engine_temp",)),
        FaultSpec("battery_undervoltage", "Charging fault", "Battery voltage sags 0.01 V/s (0.6 V/min), to at most -2.4 V.",
                  "electrical.battery", ("sensor.battery_voltage",)),
        FaultSpec("suspension_wear", "Suspension wear", "Vibration amplitude grows 1 %/s, up to 3.5x after about 4 min.",
                  "suspension.system", ("sensor.suspension_vibration",)),
        FaultSpec("wheel_speed_fl_fault", "Wheel-speed sensor fault (FL)", "FL wheel-speed reads about 40 % low.",
                  "wheel.front_left", ("sensor.wheel_speed.fl",)),
        FaultSpec("gps_dropout", "GPS dropout", "GPS stops producing samples.",
                  "structure.chassis", ("sensor.gps",)),
        FaultSpec("brake_sensor_invalid", "Brake sensor invalid", "Brake input reports an impossible value.",
                  "braking.system", ("sensor.brake_input",)),
        FaultSpec("emergency_brake", "Emergency stop", "Full braking for 3 s (changes vehicle dynamics).",
                  "braking.system", ("sensor.accel.x", "sensor.brake_input"), one_shot=True),
    ]
}
EMERGENCY_S = 3.0
OVERHEAT_C = 120.0  # cooling-failure plateau
# Degradation faults develop over minutes so trends are forecastable before
# a threshold is crossed (Milestone 4).
OVERHEAT_RATE = 0.1  # °C/s
UNDERVOLT_RATE = 0.01  # V/s
WEAR_RATE = 0.01  # vibration multiplier per s


@dataclass(frozen=True)
class SimConfig:
    seed: int = 12345
    scenario_id: str = "normal_v1"
    dt: float = 0.1  # s per tick (10 Hz)
    ambient_c: float = 22.0
    start_lat: float = 48.1374
    start_lon: float = 11.5755
    occupancy: dict[str, bool] = field(
        default_factory=lambda: {"driver": True, "front_passenger": True, "rear_left": False, "rear_right": False}
    )


@dataclass
class _Phase:
    kind: str  # idle | accelerate | cruise | brake | turn
    remaining: float  # s
    target_kmh: float
    steer_deg: float = 0.0  # steering-wheel target
    roughness: float = 1.0  # road surface multiplier


@dataclass
class VehicleDynamics:
    t: float = 0.0
    v: float = 0.0  # m/s
    a: float = 0.0  # m/s², longitudinal
    a_cmd: float = 0.0
    steer_sw: float = 0.0  # steering-wheel angle, deg, + = left
    yaw_rate: float = 0.0  # rad/s, + = left (counter-clockwise from above)
    heading: float = 0.0  # rad, 0 = north
    roll: float = 0.0  # deg
    pitch: float = 0.0  # deg
    engine_c: float = 40.0
    lat: float = 0.0
    lon: float = 0.0


class SensorSimulator:
    """Steps a vehicle-dynamics state and derives all V1 sensor values from it."""

    def __init__(self, config: SimConfig | None = None):
        self.config = config or SimConfig()
        self.reset()

    def reset(self) -> None:
        c = self.config
        self.rng = random.Random(c.seed)
        self.state = VehicleDynamics(lat=c.start_lat, lon=c.start_lon)
        self.phase = _Phase("idle", 2.0, 0.0)
        self.ticks = 0
        self.faults: dict[str, float] = {}  # fault_id -> sim time injected

    # --- fault injection ---------------------------------------------------

    def inject(self, fault_id: str) -> None:
        if fault_id not in FAULTS:
            raise KeyError(fault_id)
        self.faults.setdefault(fault_id, self.state.t)

    def clear(self, fault_id: str) -> None:
        self.faults.pop(fault_id, None)

    def _since(self, fault_id: str) -> float | None:
        t0 = self.faults.get(fault_id)
        return None if t0 is None else self.state.t - t0

    @property
    def t(self) -> float:
        return self.state.t

    # --- driving behaviour -------------------------------------------------

    def _next_phase(self) -> _Phase:
        r = self.rng
        kmh = self.state.v * 3.6
        rough = 2.2 if r.random() < 0.15 else 1.0
        if kmh < 5:
            if r.random() < 0.2:
                return _Phase("idle", r.uniform(1, 3), 0.0)
            return _Phase("accelerate", r.uniform(6, 12), r.uniform(30, 70), roughness=rough)
        kind = r.choices(["cruise", "accelerate", "brake", "turn"], weights=[4, 2, 2, 2])[0]
        if kind == "cruise":
            return _Phase("cruise", r.uniform(5, 12), kmh, roughness=rough)
        if kind == "accelerate":
            return _Phase("accelerate", r.uniform(5, 10), min(110.0, kmh + r.uniform(15, 35)), roughness=rough)
        if kind == "brake":
            stop = r.random() < 0.25
            target = 0.0 if stop else max(0.0, kmh - r.uniform(15, 40))
            return _Phase("brake", r.uniform(4, 8), target, roughness=rough)
        # turn: slow down, steer, then straighten (the next phase has steer 0)
        steer = r.choice([-1, 1]) * r.uniform(40, 160)
        return _Phase("turn", r.uniform(3, 6), min(kmh, r.uniform(25, 45)), steer_deg=steer, roughness=rough)

    # --- integration -------------------------------------------------------

    def step(self) -> dict[str, SensorValue]:
        c, s, r = self.config, self.state, self.rng
        dt = c.dt

        self.phase.remaining -= dt
        if self.phase.remaining <= 0:
            self.phase = self._next_phase()
        ph = self.phase

        # longitudinal: track target speed with accel/jerk limits
        err = ph.target_kmh / 3.6 - s.v
        s.a_cmd = max(-NORMAL_DECEL, min(MAX_ACCEL, 0.45 * err))
        jerk = JERK_LIMIT
        emergency = self._since("emergency_brake")
        if emergency is not None:
            if emergency < EMERGENCY_S:
                s.a_cmd, jerk = -MAX_DECEL, 30.0
                self.phase.target_kmh = 0.0
            else:
                self.clear("emergency_brake")
        da = max(-jerk * dt, min(jerk * dt, s.a_cmd - s.a))
        s.a += da
        s.v = max(0.0, s.v + s.a * dt)
        if s.v == 0.0 and s.a < 0:
            s.a = 0.0

        # lateral: rate-limited steering, kinematic bicycle yaw
        dsw = max(-STEER_RATE * dt, min(STEER_RATE * dt, ph.steer_deg - s.steer_sw))
        s.steer_sw += dsw
        road_wheel = math.radians(s.steer_sw / STEERING_RATIO)
        s.yaw_rate = s.v * math.tan(road_wheel) / WHEELBASE_M
        s.heading = (s.heading - s.yaw_rate * dt) % (2 * math.pi)  # + yaw (left) reduces compass heading
        ay = s.v * s.yaw_rate

        # body motion (simple static gains)
        roll_prev, pitch_prev = s.roll, s.pitch
        s.roll = 0.5 * ay  # deg per m/s²
        s.pitch = -0.3 * s.a
        roll_rate = (s.roll - roll_prev) / dt
        pitch_rate = (s.pitch - pitch_prev) / dt

        # thermal / electrical
        kmh = s.v * 3.6
        load = 0.5 * max(s.a, 0.0) / MAX_ACCEL + 0.5 * min(kmh / 130.0, 1.0)
        engine_target = 86.0 + 10.0 * load
        s.engine_c += (engine_target - s.engine_c) * dt / 90.0
        battery_c = c.ambient_c + 9.0 * (1 - math.exp(-s.t / 900.0))

        # position
        dist = s.v * dt
        s.lat += dist * math.cos(s.heading) / 111_320.0
        s.lon += dist * math.sin(s.heading) / (111_320.0 * math.cos(math.radians(s.lat)))

        s.t = round(s.t + dt, 6)
        self.ticks += 1

        n = r.gauss
        road = (0.05 + 0.004 * kmh) * ph.roughness
        half_track = s.yaw_rate * TRACK_M / 2
        wheel_l = max(0.0, (s.v - half_track) * 3.6)
        wheel_r = max(0.0, (s.v + half_track) * 3.6)
        braking = s.a_cmd < -0.3

        values: dict[str, SensorValue] = {
            "sensor.accel.x": s.a + n(0, 0.04),
            "sensor.accel.y": ay + n(0, 0.04),
            "sensor.accel.z": G + n(0, road),
            "sensor.gyro.x": roll_rate + n(0, 0.15),
            "sensor.gyro.y": pitch_rate + n(0, 0.15),
            "sensor.gyro.z": math.degrees(s.yaw_rate) + n(0, 0.1),
            "sensor.vehicle_speed": kmh + n(0, 0.1) if kmh > 0 else 0.0,
            "sensor.wheel_speed.fl": wheel_l + n(0, 0.15) if wheel_l > 0 else 0.0,
            "sensor.wheel_speed.fr": wheel_r + n(0, 0.15) if wheel_r > 0 else 0.0,
            "sensor.wheel_speed.rl": wheel_l + n(0, 0.15) if wheel_l > 0 else 0.0,
            "sensor.wheel_speed.rr": wheel_r + n(0, 0.15) if wheel_r > 0 else 0.0,
            "sensor.suspension_vibration": 0.15 + 0.012 * kmh * ph.roughness + abs(n(0, 0.03)),
            "sensor.engine_temp": s.engine_c + n(0, 0.05),
            "sensor.battery_voltage": 14.2 - 0.35 * load + n(0, 0.02),
            "sensor.battery_temp": battery_c + n(0, 0.03),
            "sensor.brake_input": min(100.0, -s.a_cmd / MAX_DECEL * 100.0) if braking else 0.0,
            "sensor.steering_input": s.steer_sw + n(0, 0.2),
            "sensor.seat_occupancy": {
                seat: "occupied" if c.occupancy.get(seat) else "unoccupied" for seat in SEATS
            },
            "sensor.seat_belt": {seat: bool(c.occupancy.get(seat)) for seat in SEATS},
            "sensor.gps": {"lat": round(s.lat, 7), "lon": round(s.lon, 7)},
        }
        self._apply_output_faults(values)
        return {k: round(v, 4) if isinstance(v, float) else v for k, v in values.items()}

    def _apply_output_faults(self, values: dict[str, SensorValue]) -> None:
        if (d := self._since("engine_overheat")) is not None:
            base = values["sensor.engine_temp"]
            values["sensor.engine_temp"] = base + min(OVERHEAT_RATE * d, max(0.0, OVERHEAT_C - base))
        if (d := self._since("battery_undervoltage")) is not None:
            values["sensor.battery_voltage"] -= min(2.4, UNDERVOLT_RATE * d)
        if (d := self._since("suspension_wear")) is not None:
            values["sensor.suspension_vibration"] *= 1.0 + min(2.5, WEAR_RATE * d)
        if self._since("wheel_speed_fl_fault") is not None:
            values["sensor.wheel_speed.fl"] *= 0.6
        if self._since("gps_dropout") is not None:
            values["sensor.gps"] = None
        if self._since("brake_sensor_invalid") is not None:
            values["sensor.brake_input"] = -999.0
