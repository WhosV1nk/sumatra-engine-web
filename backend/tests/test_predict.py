"""Predictive maintenance: robust fit, forecast gating, recommendations, API (PRD §22.1–22.2)."""

import math
import random
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app.intel.anomaly import AnomalyDetector
from app.intel.predict import Predictor, theil_sen
from app.intel.validation import validate_sample
from app.main import app, get_live
from app.registry import get_registry
from app.schemas import RecommendationStatus, RiskLevel, TrendState
from app.sim.engine import SensorSimulator, SimConfig

REG = get_registry()
NOW = datetime.now(UTC)
client = TestClient(app)
VID, SIM = "ST-001", "live-ST-001"


# --- Theil–Sen ----------------------------------------------------------------


def test_theil_sen_exact_line():
    fit = theil_sen([(t, 2.0 + 0.5 * t) for t in range(30)])
    assert fit.slope == pytest.approx(0.5) and fit.intercept == pytest.approx(2.0)
    assert fit.r2 == pytest.approx(1.0)


def test_theil_sen_resists_outliers():
    rng = random.Random(1)
    pts = [(t, 0.1 * t + rng.gauss(0, 0.05)) for t in range(60)]
    for i in range(0, 60, 6):  # 10 wild outliers
        pts[i] = (pts[i][0], 50.0)
    assert theil_sen(pts).slope == pytest.approx(0.1, abs=0.02)


# --- synthetic indicator feeds ------------------------------------------------


def predictor():
    return Predictor(REG.predictive, REG.rules)


def nominal(**over):
    v = {sid: 0.0 for sid in REG.sensors}
    v.update({
        "sensor.vehicle_speed": 50.0, "sensor.engine_temp": 90.0, "sensor.battery_voltage": 14.0,
        "sensor.battery_temp": 25.0, "sensor.suspension_vibration": 0.75, "sensor.accel.z": 9.81,
        "sensor.seat_occupancy": {}, "sensor.seat_belt": {}, "sensor.gps": {"lat": 0, "lon": 0},
    })
    v.update(over)
    return v


def feed(pr, seconds, fn, t0=0.0):
    """fn(t) -> dict of sensor overrides, called every 0.1 s."""
    t = t0
    for _ in range(round(seconds * 10)):
        t = round(t + 0.1, 6)
        v = nominal(**fn(t))
        if pr.observe(t, v, validate_sample(v, REG.validation, REG.sensors.keys())):
            pr.update([], NOW)
    return t


def test_insufficient_data_then_stable():
    pr = predictor()
    feed(pr, 20, lambda t: {})
    assert pr.forecasts["engine_temp"].state == TrendState.insufficient_data
    feed(pr, 40, lambda t: {}, 20)
    fc = pr.forecasts["engine_temp"]
    assert fc.state == TrendState.stable and fc.risk == RiskLevel.low and fc.eta_s is None


def test_linear_ramp_forecasts_eta():
    pr = predictor()
    feed(pr, 60, lambda t: {"sensor.engine_temp": 85.0 + 0.1 * t})  # 91 °C at t=60, 0.1 °C/s
    fc = pr.forecasts["engine_temp"]
    assert fc.state == TrendState.trending and fc.risk == RiskLevel.medium
    assert fc.eta_s == pytest.approx((105 - 91) / 0.1, rel=0.08)
    assert fc.eta_low_s <= fc.eta_s <= (fc.eta_high_s or math.inf)
    assert fc.projection and fc.projection[0].t == pytest.approx(60, abs=1)
    assert fc.fit.slope_per_s == pytest.approx(0.1, rel=0.05)
    assert 0 < fc.confidence <= 0.95 and len(fc.assumptions) >= 3


def test_short_eta_is_high_risk_and_crossing_is_exceeded():
    pr = predictor()
    t = feed(pr, 60, lambda t: {"sensor.engine_temp": 95.0 + 0.1 * t})  # 101 °C, ETA ~40 s
    assert pr.forecasts["engine_temp"].risk == RiskLevel.high
    feed(pr, 50, lambda t: {"sensor.engine_temp": 95.0 + 0.1 * t}, t)
    fc = pr.forecasts["engine_temp"]
    assert fc.state == TrendState.exceeded and fc.risk == RiskLevel.exceeded


def test_falling_indicator():
    pr = predictor()
    feed(pr, 60, lambda t: {"sensor.battery_voltage": 14.0 - 0.01 * t})
    fc = pr.forecasts["battery_voltage"]
    assert fc.state == TrendState.trending and fc.eta_s == pytest.approx((13.4 - 12.4) / 0.01, rel=0.1)


def test_step_is_not_a_trend():
    """A stretch of rough road (step up for the last 20 s) must not be extrapolated."""
    pr = predictor()
    feed(pr, 60, lambda t: {"sensor.suspension_vibration": 0.75 * (2.2 if t > 40 else 1.0)})
    fc = pr.forecasts["suspension_vibration_ratio"]
    assert fc.state == TrendState.stable and fc.risk == RiskLevel.low


def test_exponential_plateau_below_limit_levels_off():
    pr = predictor()
    feed(pr, 60, lambda t: {"sensor.battery_temp": 40 - 15 * math.exp(-t / 40)})  # -> 40 °C < 45
    fc = pr.forecasts["battery_temp"]
    assert fc.state == TrendState.levelling_off and fc.risk == RiskLevel.low


def test_engine_warm_up_floor():
    pr = predictor()
    feed(pr, 60, lambda t: {"sensor.engine_temp": 50 + 0.4 * t})  # steep but cold (74 °C)
    fc = pr.forecasts["engine_temp"]
    assert fc.risk == RiskLevel.low and "warming up" in fc.explanation


def test_recommendation_open_update_close():
    pr = predictor()
    t = feed(pr, 60, lambda t: {"sensor.engine_temp": 85.0 + 0.1 * t})
    [rec] = pr.recommendations.values()
    assert rec.status == RecommendationStatus.open and rec.component_id == "powertrain.engine"
    assert rec.risk == RiskLevel.medium and rec.evidence.slope_per_min == pytest.approx(6, rel=0.1)
    assert "cooling" in rec.action and rec.assumptions and rec.reason
    t = feed(pr, 25, lambda t: {"sensor.engine_temp": 91.0}, t)  # trend stops
    assert rec.status == RecommendationStatus.open  # not yet: close_after 30 s
    feed(pr, 40, lambda t: {"sensor.engine_temp": 91.0}, t)
    assert rec.status == RecommendationStatus.closed and rec.closed_t is not None
    assert pr.component_risks(REG.components)["powertrain.engine"] == RiskLevel.low


# --- with the real simulator ----------------------------------------------------


def simulate(seed, seconds, fault=None, inject_after=150.0):
    sim = SensorSimulator(SimConfig(seed=seed))
    det = AnomalyDetector(REG.sensors, REG.validation, REG.rules)
    pr = predictor()
    first_hot = first_anomaly = None
    injected = False
    for _ in range(round(seconds * 10)):
        v = sim.step()
        if fault and not injected and sim.t >= inject_after and v["sensor.vehicle_speed"] > 30:
            sim.inject(fault)
            injected = True
        q = validate_sample(v, REG.validation, REG.sensors.keys())
        det.update(sim.t, v, q)
        if first_anomaly is None and det.anomalies:
            first_anomaly = sim.t
        if pr.observe(sim.t, v, q):
            pr.update(det.open, NOW)
            if first_hot is None and any(f.risk in (RiskLevel.medium, RiskLevel.high) for f in pr.forecasts.values()):
                first_hot = sim.t
    return pr, first_hot, first_anomaly


@pytest.mark.parametrize("seed", [12345, 1, 4, 6])
def test_normal_driving_raises_no_maintenance_risk(seed):
    pr, first_hot, _ = simulate(seed, 600)
    assert first_hot is None
    assert pr.recommendations == {}


@pytest.mark.parametrize("fault,indicator", [("engine_overheat", "engine_temp"), ("battery_undervoltage", "battery_voltage")])
def test_degradation_is_forecast_before_the_anomaly(fault, indicator):
    pr, first_hot, first_anomaly = simulate(12345, 480, fault)
    assert first_hot is not None and first_anomaly is not None
    assert first_anomaly - first_hot >= 60, (first_hot, first_anomaly)
    rec = next(r for r in pr.recommendations.values() if r.indicator_id == indicator)
    assert rec.risk in (RiskLevel.medium, RiskLevel.high, RiskLevel.exceeded)


# --- API / WebSocket ------------------------------------------------------------


@pytest.fixture
def fresh():
    live = get_live()
    live.reset()
    yield live
    live.reset()


def test_maintenance_endpoints(fresh):
    m = client.get(f"/api/v1/vehicles/{VID}/maintenance").json()
    assert m["recommendations"] == [] and "Not validated" in m["disclaimer"]
    assert m["component_risks"]["powertrain.engine"] == "none" and m["component_risks"]["cabin"] == "none"

    fresh.advance(1500)  # warm engine
    client.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "engine_overheat"})
    fresh.advance(800)

    m = client.get(f"/api/v1/vehicles/{VID}/maintenance").json()
    recs = [r for r in m["recommendations"] if r["indicator_id"] == "engine_temp"]
    assert recs and recs[0]["status"] == "open"
    assert m["component_risks"]["powertrain.engine"] in ("medium", "high", "exceeded")

    [fc] = client.get("/api/v1/components/powertrain.engine/forecast").json()
    assert fc["state"] in ("trending", "exceeded") and fc["assumptions"]
    [tr] = client.get("/api/v1/components/powertrain.engine/trend").json()
    assert len(tr["samples"]) >= 200 and tr["fit"]["method"] == "theil_sen_linear_v1"
    hist = client.get("/api/v1/components/powertrain.engine/health/history").json()
    assert len(hist["samples"]) >= 200
    assert client.get("/api/v1/components/cabin/forecast").json() == []

    client.post(f"/api/v1/simulations/{SIM}/reset")
    m = client.get(f"/api/v1/vehicles/{VID}/maintenance").json()
    assert m["recommendations"] == []
    assert client.get("/api/v1/components/powertrain.engine/health/history").json()["samples"] == []


def test_unknown_component_404():
    assert client.get("/api/v1/components/nope/forecast").status_code == 404
    assert client.get("/api/v1/components/nope/health/history").status_code == 404


def test_websocket_maintenance_events(fresh):
    with TestClient(app) as c, c.websocket_connect(f"/ws/vehicles/{VID}/state") as ws:
        snap = ws.receive_json()
        assert "maintenance" in snap["payload"]
        fresh.advance(1500)
        c.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "battery_undervoltage"})
        fresh.advance(900)
        rec = None
        for _ in range(400):
            msg = ws.receive_json()
            if msg["event_type"] == "maintenance_update":
                recs = [r for r in msg["payload"]["recommendations"] if r["indicator_id"] == "battery_voltage"]
                if recs:
                    rec = recs[0]
                    break
        assert rec and rec["component_id"] == "electrical.battery"
