"""Integration: faults -> anomalies -> health -> API/WebSocket (PRD §22.2)."""

import pytest
from fastapi.testclient import TestClient

from app.intel.anomaly import AnomalyDetector
from app.intel.validation import validate_sample
from app.main import app, get_live
from app.registry import get_registry
from app.sim.engine import SensorSimulator, SimConfig

client = TestClient(app)
VID = "ST-001"
SIM = f"live-{VID}"


@pytest.fixture(autouse=True)
def fresh_sim():
    live = get_live()
    live.reset()
    live.set_speed(1.0)
    yield live
    live.reset()


def component_health(cid):
    return client.get(f"/api/v1/components/{cid}/health").json()


@pytest.mark.parametrize("seed", [12345, 1, 2, 3, 4])
def test_normal_driving_raises_no_anomalies(seed):
    """False-positive guard: 10 simulated minutes of normal operation."""
    reg = get_registry()
    sim = SensorSimulator(SimConfig(seed=seed))
    det = AnomalyDetector(reg.sensors, reg.validation, reg.rules)
    for _ in range(6000):
        values = sim.step()
        det.update(sim.t, values, validate_sample(values, reg.validation, reg.sensors.keys()))
    assert det.anomalies == {}, [(a.type, a.description) for a in det.anomalies.values()]


def test_fault_catalog():
    faults = {f["fault_id"]: f for f in client.get("/api/v1/simulations/faults").json()}
    assert {"engine_overheat", "suspension_wear", "gps_dropout", "emergency_brake"} <= set(faults)
    assert faults["emergency_brake"]["one_shot"] is True


def test_overheat_flows_to_anomaly_and_health(fresh_sim):
    baseline = component_health("powertrain.engine")
    assert baseline["health_value"] == 94 and baseline["anomaly_ids"] == []

    fresh_sim.advance(300)
    info = client.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "engine_overheat"}).json()
    assert info["mode"] == "anomaly" and info["active_faults"] == ["engine_overheat"]
    assert info["fault_log"][0] == {"fault_id": "engine_overheat", "action": "inject", "t": 30.0}
    fresh_sim.advance(1200)  # +120 s at 0.5 °C/s toward 120 °C

    anomalies = client.get(f"/api/v1/vehicles/{VID}/anomalies").json()
    eng = [a for a in anomalies if a["component_id"] == "powertrain.engine"]
    assert len(eng) == 1 and eng[0]["type"] == "range_exceeded" and eng[0]["status"] == "active"
    assert eng[0]["evidence"]["threshold"] == 105 and eng[0]["sensor_ids"] == ["sensor.engine_temp"]

    h = component_health("powertrain.engine")
    assert h["health_value"] < baseline["health_value"]
    assert h["anomaly_ids"] == [eng[0]["anomaly_id"]] and "cooling" in h["recommendation"]
    assert client.get(f"/api/v1/vehicles/{VID}/state").json()["mode"] == "anomaly"

    # clear the fault: the output offset disappears, so the anomaly resolves after clear_after (5 s)
    client.delete(f"/api/v1/simulations/{SIM}/faults/engine_overheat")
    fresh_sim.advance(200)
    a = client.get(f"/api/v1/anomalies/{eng[0]['anomaly_id']}").json()
    assert a["status"] == "resolved"
    assert component_health("powertrain.engine")["health_value"] == baseline["health_value"]


def test_dismiss_restores_health_but_keeps_record(fresh_sim):
    fresh_sim.advance(100)
    client.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "gps_dropout"})
    fresh_sim.advance(30)
    [a] = client.get(f"/api/v1/vehicles/{VID}/anomalies", params={"status": "new"}).json()
    assert a["type"] == "signal_missing"
    assert client.get("/api/v1/sensors/sensor.gps").json()["status"] == "offline"
    chassis = component_health("structure.chassis")
    assert chassis["data_quality"] == "partial"

    r = client.patch(f"/api/v1/anomalies/{a['anomaly_id']}", json={"status": "dismissed"})
    assert r.status_code == 200 and r.json()["status"] == "dismissed"
    assert component_health("structure.chassis")["anomaly_ids"] == []
    assert client.patch(f"/api/v1/anomalies/{a['anomaly_id']}", json={"status": "dismissed"}).status_code == 409
    assert client.patch(f"/api/v1/anomalies/{a['anomaly_id']}", json={"status": "resolved"}).status_code == 422


def test_invalid_sensor_status_and_exclusion(fresh_sim):
    fresh_sim.advance(50)
    client.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "brake_sensor_invalid"})
    fresh_sim.advance(20)
    assert client.get("/api/v1/sensors/sensor.brake_input").json()["status"] == "invalid"
    hist = client.get("/api/v1/sensors/sensor.brake_input/history").json()["samples"]
    assert all(s["value"] >= 0 for s in hist)  # invalid samples never enter history


def test_wheel_sensor_fault_marks_sensor_degraded(fresh_sim):
    # drive until moving, then fault
    for _ in range(100):
        fresh_sim.advance(10)
        if fresh_sim.latest["sensor.vehicle_speed"][1] > 30:
            break
    client.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "wheel_speed_fl_fault"})
    fresh_sim.advance(40)
    assert client.get("/api/v1/sensors/sensor.wheel_speed.fl").json()["status"] == "degraded"
    types = {a["type"] for a in client.get(f"/api/v1/vehicles/{VID}/anomalies").json()}
    assert "signal_inconsistency" in types


def test_reset_clears_anomalies_faults_and_health(fresh_sim):
    fresh_sim.advance(100)
    client.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "gps_dropout"})
    fresh_sim.advance(30)
    assert client.get(f"/api/v1/vehicles/{VID}/anomalies").json()
    info = client.post(f"/api/v1/simulations/{SIM}/reset").json()
    assert info["active_faults"] == [] and info["fault_log"] == [] and info["mode"] == "normal"
    assert client.get(f"/api/v1/vehicles/{VID}/anomalies").json() == []


def test_fault_errors():
    assert client.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "nope"}).status_code == 404
    assert client.delete(f"/api/v1/simulations/{SIM}/faults/nope").status_code == 404
    assert client.get("/api/v1/anomalies/AN-9999").status_code == 404


def test_websocket_streams_anomaly_and_health_updates():
    live = get_live()
    with TestClient(app) as c, c.websocket_connect(f"/ws/vehicles/{VID}/state") as ws:
        snap = ws.receive_json()
        assert {"health", "anomalies"} <= set(snap["payload"])
        live.advance(50)
        c.post(f"/api/v1/simulations/{SIM}/faults", json={"fault_id": "gps_dropout"})
        live.advance(20)
        anomaly, chassis = None, None
        for _ in range(40):
            msg = ws.receive_json()
            p = msg["payload"]
            if msg["event_type"] == "anomaly_update":
                anomaly = p["anomaly"]
            elif msg["event_type"] == "health_update":
                c = next(x for x in p["health"]["components"] if x["component_id"] == "structure.chassis")
                if c["anomaly_ids"]:
                    chassis = c
            if anomaly and chassis:
                break
        assert anomaly and anomaly["type"] == "signal_missing"
        assert chassis and chassis["anomaly_ids"] == [anomaly["anomaly_id"]]
