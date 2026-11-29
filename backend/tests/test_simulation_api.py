"""Integration tests: live simulation endpoints and WebSocket stream (PRD §12.6, §12.8, §22.2)."""

import pytest
from fastapi.testclient import TestClient

from app.main import app, get_live

client = TestClient(app)  # no lifespan: the background loop is off, tests step the sim directly
VID = "ST-001"
SIM = f"live-{VID}"


@pytest.fixture(autouse=True)
def fresh_sim():
    live = get_live()
    live.reset()
    live.set_speed(1.0)
    if live.config.seed != 12345:
        live.set_seed(12345)
    yield live
    live.reset()


def test_scenarios_listed():
    ids = [s["scenario_id"] for s in client.get("/api/v1/simulations/scenarios").json()]
    assert "normal_v1" in ids


def test_initial_state_is_idle_and_offline():
    info = client.get(f"/api/v1/simulations/{SIM}").json()
    assert info["status"] == "idle"
    assert info["sim_time"] == 0
    assert info["seed"] == 12345
    assert info["source"] == "simulation"
    state = client.get(f"/api/v1/vehicles/{VID}/sensor-state").json()
    assert state["readings"] == []
    assert set(state["statuses"].values()) == {"offline"}
    vstate = client.get(f"/api/v1/vehicles/{VID}/state").json()
    assert vstate["simulation_id"] == SIM
    assert vstate["simulation_active"] is False
    assert vstate["sensors_available"] == 0


def test_start_step_pause(fresh_sim):
    assert client.post(f"/api/v1/simulations/{SIM}/start").json()["status"] == "running"
    assert client.get(f"/api/v1/vehicles/{VID}/state").json()["simulation_active"] is True
    fresh_sim.advance(50)
    state = client.get(f"/api/v1/vehicles/{VID}/sensor-state").json()
    assert state["sim_time"] == 5.0
    assert len(state["readings"]) == 20
    assert set(state["statuses"].values()) == {"simulated"}
    reading = next(r for r in state["readings"] if r["sensor_id"] == "sensor.vehicle_speed")
    assert reading["unit"] == "km/h" and reading["source"] == "simulation" and reading["t"] == 5.0
    sensor = client.get("/api/v1/sensors/sensor.engine_temp").json()
    assert sensor["status"] == "simulated"
    assert client.post(f"/api/v1/simulations/{SIM}/pause").json()["status"] == "paused"


def test_reset_clears_simulation_data(fresh_sim):
    client.post(f"/api/v1/simulations/{SIM}/start")
    fresh_sim.advance(100)
    info = client.post(f"/api/v1/simulations/{SIM}/reset").json()
    assert info["status"] == "idle" and info["sim_time"] == 0 and info["sim_epoch"] is None
    assert client.get(f"/api/v1/vehicles/{VID}/sensor-state").json()["readings"] == []
    assert client.get("/api/v1/sensors/sensor.accel.x/history").json()["samples"] == []
    # configuration data is untouched
    assert len(client.get(f"/api/v1/vehicles/{VID}/components").json()) == 15


def test_history_window_and_downsampling(fresh_sim):
    fresh_sim.advance(600)  # 60 s
    h = client.get("/api/v1/sensors/sensor.vehicle_speed/history", params={"window_s": 10}).json()
    assert h["unit"] == "km/h" and not h["downsampled"]
    assert 100 <= len(h["samples"]) <= 101
    assert h["samples"][-1]["t"] == 60.0
    h = client.get(
        "/api/v1/sensors/sensor.vehicle_speed/history", params={"window_s": 60, "max_points": 20}
    ).json()
    assert h["downsampled"] and len(h["samples"]) <= 20


def test_history_validation():
    assert client.get("/api/v1/sensors/sensor.gps/history", params={"window_s": 0}).status_code == 422
    assert client.get("/api/v1/sensors/nope/history").status_code == 404


def test_replay_after_reset_is_identical(fresh_sim):
    fresh_sim.advance(300)
    first = client.get("/api/v1/sensors/sensor.accel.x/history").json()["samples"]
    client.post(f"/api/v1/simulations/{SIM}/reset")
    fresh_sim.advance(300)
    assert client.get("/api/v1/sensors/sensor.accel.x/history").json()["samples"] == first


def test_seed_change_only_at_t0(fresh_sim):
    r = client.patch(f"/api/v1/simulations/{SIM}", json={"seed": 42})
    assert r.status_code == 200 and r.json()["seed"] == 42
    fresh_sim.advance(10)
    assert client.patch(f"/api/v1/simulations/{SIM}", json={"seed": 7}).status_code == 409


def test_speed_validation():
    assert client.patch(f"/api/v1/simulations/{SIM}", json={"speed": 5}).json()["speed"] == 5
    assert client.patch(f"/api/v1/simulations/{SIM}", json={"speed": 0}).status_code == 422
    assert client.patch(f"/api/v1/simulations/{SIM}", json={"speed": 50}).status_code == 422


def test_unknown_simulation_404():
    assert client.post("/api/v1/simulations/nope/start").status_code == 404


def test_websocket_streams_status_and_samples():
    # lifespan on: background loop running
    with TestClient(app) as c, c.websocket_connect(f"/ws/vehicles/{VID}/state") as ws:
        snap = ws.receive_json()
        assert snap["event_type"] == "snapshot" and snap["vehicle_id"] == VID
        assert snap["payload"]["simulation"]["status"] == "idle"

        c.patch(f"/api/v1/simulations/{SIM}", json={"speed": 10})
        assert ws.receive_json()["event_type"] == "simulation_status"
        c.post(f"/api/v1/simulations/{SIM}/start")
        msg = ws.receive_json()
        assert msg["event_type"] == "simulation_status"
        assert msg["payload"]["simulation"]["status"] == "running"

        seen = set()
        for _ in range(10):
            msg = ws.receive_json()
            seen.add(msg["event_type"])
            if msg["event_type"] == "sensor_update":
                samples = msg["payload"]["samples"]
                assert samples and set(samples[0]["values"]) >= {"sensor.vehicle_speed"}
                break
        assert "sensor_update" in seen
        # first samples flip sensors offline -> simulated
        assert get_live().sensor_status("sensor.gps") == "simulated"
        c.post(f"/api/v1/simulations/{SIM}/pause")


def test_websocket_unknown_vehicle_rejected():
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect), client.websocket_connect("/ws/vehicles/NOPE/state") as ws:
        ws.receive_json()
