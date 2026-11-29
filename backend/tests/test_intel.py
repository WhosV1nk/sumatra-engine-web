"""Unit tests: signal validation, anomaly rules, health assessment, fault injection (PRD §22.1)."""

from datetime import UTC, datetime

import pytest

from app.intel.anomaly import AnomalyDetector
from app.intel.health import assess
from app.intel.validation import Quality, validate, validate_sample
from app.registry import get_registry
from app.schemas import AnomalyStatus, Severity
from app.sim.engine import FAULTS, SensorSimulator, SimConfig

REG = get_registry()
DT = 0.1


# --- validation ---------------------------------------------------------------


@pytest.mark.parametrize(
    "value,spec,expected",
    [
        (None, {}, Quality.missing),
        (5.0, {"physical": [0, 10]}, Quality.valid),
        (-999.0, {"physical": [0, 100]}, Quality.invalid),
        (float("nan"), {}, Quality.invalid),
        (float("inf"), {}, Quality.invalid),
        ("hot", {}, Quality.invalid),
        (True, {"physical": [0, 1]}, Quality.invalid),  # bool is not a numeric reading
        ({"lat": 1, "lon": 2}, {"type": "object"}, Quality.valid),
        (3.0, {"type": "object"}, Quality.invalid),
    ],
)
def test_validate(value, spec, expected):
    assert validate(value, spec) == expected


def test_validate_sample_marks_absent_sensors_missing():
    q = validate_sample({"sensor.engine_temp": 90.0}, REG.validation, REG.sensors.keys())
    assert q["sensor.engine_temp"] == Quality.valid
    assert q["sensor.gps"] == Quality.missing


def test_normal_simulation_is_entirely_valid():
    sim = SensorSimulator()
    for _ in range(3000):
        q = validate_sample(sim.step(), REG.validation, REG.sensors.keys())
        assert set(q.values()) == {Quality.valid}


# --- detector helpers ---------------------------------------------------------


def nominal(**overrides):
    v = {
        "sensor.accel.x": 0.1, "sensor.accel.y": 0.0, "sensor.accel.z": 9.81,
        "sensor.gyro.x": 0.0, "sensor.gyro.y": 0.0, "sensor.gyro.z": 0.0,
        "sensor.vehicle_speed": 50.0,
        "sensor.wheel_speed.fl": 50.0, "sensor.wheel_speed.fr": 50.0,
        "sensor.wheel_speed.rl": 50.0, "sensor.wheel_speed.rr": 50.0,
        "sensor.suspension_vibration": 0.75, "sensor.engine_temp": 90.0,
        "sensor.battery_voltage": 14.0, "sensor.battery_temp": 25.0,
        "sensor.brake_input": 0.0, "sensor.steering_input": 0.0,
        "sensor.seat_occupancy": {"driver": "occupied"}, "sensor.seat_belt": {"driver": True},
        "sensor.gps": {"lat": 48.0, "lon": 11.0},
    }
    v.update(overrides)
    return v


def detector():
    return AnomalyDetector(REG.sensors, REG.validation, REG.rules)


def feed(det, seconds, t0=0.0, **overrides):
    t = t0
    for _ in range(round(seconds / DT)):
        t = round(t + DT, 6)
        values = nominal(**overrides)
        det.update(t, values, validate_sample(values, REG.validation, REG.sensors.keys()))
    return t


def only(det):
    assert len(det.anomalies) == 1, det.anomalies
    return next(iter(det.anomalies.values()))


# --- rules --------------------------------------------------------------------


def test_nominal_signals_raise_nothing():
    det = detector()
    feed(det, 30)
    assert det.anomalies == {}


def test_range_rule_lifecycle_new_active_resolved():
    det = detector()
    t = feed(det, 0.5, **{"sensor.engine_temp": 110.0})
    assert det.anomalies == {}  # below min_duration (1 s)
    t = feed(det, 0.6, t, **{"sensor.engine_temp": 110.0})
    a = only(det)
    assert a.type == "range_exceeded" and a.component_id == "powertrain.engine"
    assert a.status == AnomalyStatus.new
    assert a.evidence.threshold == 105 and a.evidence.observed == 110.0
    assert "cooling" in a.recommendation
    t = feed(det, 3.1, t, **{"sensor.engine_temp": 112.0})
    assert a.status == AnomalyStatus.active and a.evidence.peak == 112.0
    t = feed(det, 4.0, t)  # back to normal, but not long enough to clear (5 s)
    assert a.status == AnomalyStatus.active
    feed(det, 1.5, t)
    assert a.status == AnomalyStatus.resolved and a.resolved_t is not None


def test_range_severity_scales_with_exceedance():
    det = detector()
    feed(det, 2, **{"sensor.engine_temp": 106.0})  # 0.7 % of span over
    assert only(det).severity == Severity.low
    det = detector()
    feed(det, 2, **{"sensor.engine_temp": 140.0})  # 26 % over
    assert only(det).severity == Severity.high


def test_low_battery_voltage():
    det = detector()
    feed(det, 2, **{"sensor.battery_voltage": 12.0})
    a = only(det)
    assert a.component_id == "electrical.battery" and "below operating min" in a.description


def test_missing_and_invalid_samples():
    det = detector()
    feed(det, 1.2, **{"sensor.gps": None})
    assert only(det).type == "signal_missing"
    det = detector()
    feed(det, 0.5, **{"sensor.brake_input": -999.0})
    a = only(det)
    assert a.type == "invalid_value"
    assert a.evidence.observed == -999.0 and a.component_id == "braking.system"


def test_invalid_samples_do_not_trigger_range_rules():
    det = detector()
    feed(det, 3, **{"sensor.engine_temp": 500.0})  # beyond physical range [-40, 200]
    assert {a.type for a in det.anomalies.values()} == {"invalid_value"}


def test_hard_deceleration():
    det = detector()
    feed(det, 0.3, **{"sensor.accel.x": -6.0})
    a = only(det)
    assert a.type == "hard_deceleration" and a.severity == Severity.medium
    det = detector()
    feed(det, 0.3, **{"sensor.accel.x": -9.0})
    assert only(det).severity == Severity.high


def test_vibration_needs_sustained_exceedance():
    det = detector()
    expected = 0.15 + 0.012 * 50
    t = feed(det, 4, **{"sensor.suspension_vibration": expected * 2.8})
    assert det.anomalies == {}  # rough patch shorter than 5 s
    feed(det, 1.2, t, **{"sensor.suspension_vibration": expected * 2.8})
    a = only(det)
    assert a.component_id == "suspension.system" and a.severity == Severity.medium


def test_wheel_speed_inconsistency():
    det = detector()
    feed(det, 2.1, **{"sensor.wheel_speed.fl": 30.0})
    a = only(det)
    assert a.type == "signal_inconsistency" and a.component_id == "wheel.front_left"
    assert det.degraded_sensors() == {"sensor.wheel_speed.fl"}


def test_inconsistency_ignored_at_low_speed():
    det = detector()
    feed(det, 3, **{"sensor.vehicle_speed": 5.0, "sensor.wheel_speed.fl": 2.0})
    assert det.anomalies == {}


def test_dismissed_stays_dismissed_then_new_occurrence_opens_new_anomaly():
    det = detector()
    t = feed(det, 2, **{"sensor.engine_temp": 110.0})
    a = only(det)
    det.dismiss(a.anomaly_id)
    t = feed(det, 4, t, **{"sensor.engine_temp": 110.0})
    assert a.status == AnomalyStatus.dismissed
    t = feed(det, 6, t)  # clears
    assert a.status == AnomalyStatus.dismissed and a.resolved_t is not None
    feed(det, 2, t, **{"sensor.engine_temp": 110.0})
    assert len(det.anomalies) == 2


# --- health -------------------------------------------------------------------


def test_health_is_baseline_without_anomalies():
    q = validate_sample(nominal(), REG.validation, REG.sensors.keys())
    h = assess(REG, [], q, REG.rules["severity_penalty"], datetime.now(UTC))
    engine = next(c for c in h.components if c.component_id == "powertrain.engine")
    assert engine.health_value == REG.baseline["powertrain.engine"]
    assert engine.confidence == 0.9 and engine.data_quality == "good"
    assert "Not a certified" in h.disclaimer


def test_anomaly_penalises_its_component_and_vehicle_index():
    det = detector()
    feed(det, 2, **{"sensor.engine_temp": 140.0})  # high severity
    q = validate_sample(nominal(), REG.validation, REG.sensors.keys())
    before = assess(REG, [], q, REG.rules["severity_penalty"], datetime.now(UTC))
    after = assess(REG, det.open, q, REG.rules["severity_penalty"], datetime.now(UTC))
    eng = next(c for c in after.components if c.component_id == "powertrain.engine")
    assert eng.health_value == REG.baseline["powertrain.engine"] - 40
    assert eng.status == "degraded" and eng.anomaly_ids and eng.recommendation
    assert after.health_index < before.health_index


def test_missing_data_lowers_confidence_not_health():
    q = validate_sample(nominal(**{"sensor.battery_temp": None}), REG.validation, REG.sensors.keys())
    h = assess(REG, [], q, REG.rules["severity_penalty"], datetime.now(UTC))
    bat = next(c for c in h.components if c.component_id == "electrical.battery")
    assert bat.health_value == REG.baseline["electrical.battery"]
    assert bat.data_quality == "partial" and bat.confidence == 0.7


# --- fault injection ----------------------------------------------------------


def run_with_fault(fault: str | None, inject_at: int, ticks: int, seed=5):
    sim = SensorSimulator(SimConfig(seed=seed))
    out = []
    for i in range(ticks):
        if fault and i == inject_at:
            sim.inject(fault)
        out.append(sim.step())
    return out


def test_output_fault_leaves_other_signals_identical():
    base = run_with_fault(None, 0, 600)
    faulty = run_with_fault("engine_overheat", 200, 600)
    assert base[:200] == faulty[:200]
    for b, f in zip(base, faulty, strict=True):
        assert b["sensor.vehicle_speed"] == f["sensor.vehicle_speed"]
    assert faulty[-1]["sensor.engine_temp"] > base[-1]["sensor.engine_temp"] + 3.5  # 40 s x 0.1 °C/s


def test_fault_injection_is_reproducible():
    assert run_with_fault("emergency_brake", 300, 600) == run_with_fault("emergency_brake", 300, 600)


@pytest.mark.parametrize("fault", list(FAULTS))
def test_every_fault_is_detected_end_to_end(fault):
    """Simulator fault -> validation -> rules: each catalogued fault yields an anomaly on its component."""
    sim = SensorSimulator(SimConfig(seed=11))
    det = detector()
    injected = False
    for i in range(4200):  # 7 min; inject after 20 s, once above 40 km/h
        values = sim.step()
        if not injected and i >= 200 and values["sensor.vehicle_speed"] > 40:
            sim.inject(fault)
            injected = True
        det.update(sim.t, values, validate_sample(values, REG.validation, REG.sensors.keys()))
    assert injected
    spec = FAULTS[fault]
    hits = [a for a in det.anomalies.values() if a.component_id == spec.component_id or set(a.sensor_ids) & set(spec.sensor_ids)]
    assert hits, f"{fault} produced no anomaly; got {[a.type for a in det.anomalies.values()]}"


def test_emergency_brake_expires():
    sim = SensorSimulator()
    for _ in range(300):
        sim.step()
    sim.inject("emergency_brake")
    for _ in range(40):
        sim.step()
    assert "emergency_brake" not in sim.faults
