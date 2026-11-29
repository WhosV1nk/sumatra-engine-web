"""Unit tests for the deterministic sensor simulator (PRD §13.3–13.4, §22.1)."""

import statistics

from app.registry import get_registry
from app.sim.engine import SensorSimulator, SimConfig


def run(seed: int = 12345, seconds: float = 120) -> list[dict]:
    sim = SensorSimulator(SimConfig(seed=seed))
    return [sim.step() for _ in range(int(seconds / sim.config.dt))]


def test_covers_every_registered_sensor():
    sample = SensorSimulator().step()
    assert set(sample) == set(get_registry().sensors)


def test_same_seed_is_reproducible():
    assert run(7, 60) == run(7, 60)


def test_different_seed_differs():
    assert run(7, 60) != run(8, 60)


def test_reset_replays_identically():
    sim = SensorSimulator(SimConfig(seed=99))
    first = [sim.step() for _ in range(300)]
    sim.reset()
    assert sim.t == 0
    assert [sim.step() for _ in range(300)] == first


def test_time_advances_by_dt():
    sim = SensorSimulator()
    for _ in range(50):
        sim.step()
    assert sim.t == 5.0


def test_vehicle_actually_drives():
    speeds = [s["sensor.vehicle_speed"] for s in run(seconds=300)]
    assert max(speeds) > 30
    assert min(speeds) >= 0


def test_wheel_speeds_agree_with_vehicle_speed():
    for s in run(seconds=300):
        mean_wheel = statistics.mean(s[f"sensor.wheel_speed.{w}"] for w in ("fl", "fr", "rl", "rr"))
        assert abs(mean_wheel - s["sensor.vehicle_speed"]) < 1.5


def test_turns_split_left_and_right_wheels():
    # left turn (positive yaw) -> right wheels faster than left
    splits = [
        (s["sensor.gyro.z"], s["sensor.wheel_speed.fr"] - s["sensor.wheel_speed.fl"])
        for s in run(seconds=600)
        if abs(s["sensor.gyro.z"]) > 5
    ]
    assert splits, "expected at least one turn in 10 simulated minutes"
    agree = sum((yaw > 0) == (diff > 0) for yaw, diff in splits)
    assert agree / len(splits) > 0.95


def test_yaw_follows_steering_direction():
    pairs = [(s["sensor.steering_input"], s["sensor.gyro.z"]) for s in run(seconds=600)]
    moving_turns = [(st, yaw) for st, yaw in pairs if abs(st) > 30 and abs(yaw) > 3]
    assert moving_turns
    assert all((st > 0) == (yaw > 0) for st, yaw in moving_turns)


def test_brake_input_only_when_decelerating():
    for s in run(seconds=300):
        if s["sensor.brake_input"] > 10:
            assert s["sensor.accel.x"] < 0.3


def test_values_stay_in_plausible_ranges():
    for s in run(seconds=600):
        assert 0 <= s["sensor.vehicle_speed"] <= 125
        assert 20 <= s["sensor.engine_temp"] <= 105
        assert 13.0 <= s["sensor.battery_voltage"] <= 14.5
        assert 0 <= s["sensor.brake_input"] <= 100
        assert abs(s["sensor.accel.x"]) < 7
        assert 9.81 - 4 < s["sensor.accel.z"] < 9.81 + 4  # rough road at speed


def test_vibration_grows_with_speed():
    samples = run(seconds=600)
    slow = [s["sensor.suspension_vibration"] for s in samples if s["sensor.vehicle_speed"] < 10]
    fast = [s["sensor.suspension_vibration"] for s in samples if s["sensor.vehicle_speed"] > 50]
    assert statistics.mean(fast) > statistics.mean(slow)


def test_occupancy_follows_config():
    occ = {"driver": True, "front_passenger": False, "rear_left": True, "rear_right": False}
    s = SensorSimulator(SimConfig(occupancy=occ)).step()
    assert s["sensor.seat_occupancy"]["rear_left"] == "occupied"
    assert s["sensor.seat_occupancy"]["front_passenger"] == "unoccupied"
    assert s["sensor.seat_belt"]["driver"] is True


def test_gps_moves_when_driving():
    samples = run(seconds=120)
    a, b = samples[0]["sensor.gps"], samples[-1]["sensor.gps"]
    assert (a["lat"], a["lon"]) != (b["lat"], b["lon"])
