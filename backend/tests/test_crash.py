"""Crash simulator: generation, detection, assessments, incidents, API (PRD §22.1–22.2)."""

import math
import re

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.crash.assess import damage, incident_severity, occupants
from app.crash.events import detect, timeline
from app.crash.generator import generate
from app.main import app, get_crash, get_live
from app.registry import get_registry
from app.schemas import CrashConfig
from app.store import get_store

REG = get_registry()
client = TestClient(app)
VID = "ST-001"
LIVE = f"live-{VID}"


def run(**kw):
    cfg = CrashConfig(**kw)
    r = generate(cfg)
    d = detect(r)
    return cfg, r, d


def dmg_map(cfg, d):
    return {x.component_id: x for x in damage(cfg, d, REG.components)}


# --- configuration -------------------------------------------------------------


@pytest.mark.parametrize(
    "kw",
    [
        {"scenario_type": "side_impact", "impact_direction": "front"},
        {"scenario_type": "front_impact", "impact_location": "rear"},
        {"scenario_type": "rear_impact", "vehicle_speed_kmh": 50, "other_vehicle_speed_kmh": 40},
        {"scenario_type": "rollover", "vehicle_speed_kmh": 20},
        {"scenario_type": "front_impact", "vehicle_speed_kmh": 200},
        {"scenario_type": "front_impact", "occupancy": {"boot": True}},
    ],
)
def test_invalid_configs_rejected(kw):
    with pytest.raises(ValidationError):
        CrashConfig(**kw)


def test_defaults_per_type():
    c = CrashConfig(scenario_type="side_impact")
    assert c.impact_direction == "left" and c.impact_location == "center"
    assert c.seatbelts["driver"] == "fastened" and c.seatbelts["rear_left"] == "unknown"


# --- generation and detection --------------------------------------------------------


def test_deterministic():
    a, b = generate(CrashConfig(scenario_type="front_impact")), generate(CrashConfig(scenario_type="front_impact"))
    assert a.samples == b.samples and a.poses == b.poses
    c = generate(CrashConfig(scenario_type="front_impact", seed=7))
    assert a.samples != c.samples


@pytest.mark.parametrize("sev", ["low", "medium", "high"])
def test_front_impact_delta_v_matches_model(sev):
    cfg, r, d = run(scenario_type="front_impact", vehicle_speed_kmh=60, severity=sev)
    factor = {"low": 0.35, "medium": 0.65, "high": 1.0}[sev]
    assert d.kind == "impact_detected"
    assert abs(d.zero_t - cfg.pre_event_s) < 0.1  # detected, not configured
    assert d.delta_v_kmh == pytest.approx(60 * 1.1 * factor, rel=0.06)
    assert r.samples[-1]["sensor.vehicle_speed"] < 0.5 and d.rest_idx is not None


def test_peak_matches_haversine_pulse():
    _cfg, _r, d = run(scenario_type="front_impact", vehicle_speed_kmh=60, severity="medium")
    dv = 60 / 3.6 * 1.1 * 0.65
    assert d.peak_g * 9.81 == pytest.approx(2 * dv / 0.10, rel=0.06)


def test_brake_manoeuvre_lowers_impact_speed():
    _, _, plain = run(scenario_type="front_impact", vehicle_speed_kmh=60, severity="high")
    _cfg, r, braked = run(scenario_type="front_impact", vehicle_speed_kmh=60, severity="high", maneuver="brake")
    assert braked.delta_v_kmh < plain.delta_v_kmh * 0.5
    assert braked.maneuver_idx is not None
    assert any(e.type == "maneuver_detected" for e in timeline(r, braked, "X"))


def test_side_impact_direction_and_rotation():
    _, r, _d = run(scenario_type="side_impact", impact_direction="left", impact_location="front")
    ay = [s["sensor.accel.y"] for s in r.samples]
    assert min(ay) < -50  # struck on the left: pushed to the right (-y)
    assert r.poses[-1].heading_deg < -10  # nose pushed clockwise
    _, r2, _ = run(scenario_type="side_impact", impact_direction="right", impact_location="front")
    assert max(s["sensor.accel.y"] for s in r2.samples) > 50 and r2.poses[-1].heading_deg > 10


def test_rear_impact_pushes_forward():
    _, r, d = run(scenario_type="rear_impact", vehicle_speed_kmh=0, other_vehicle_speed_kmh=60, severity="medium")
    assert max(s["sensor.accel.x"] for s in r.samples) > 40
    assert d.delta_v_kmh == pytest.approx(60 * 0.5 * 1.1 * 0.65, rel=0.08)


@pytest.mark.parametrize("sev,angle", [("low", 90), ("medium", 180), ("high", 360)])
def test_rollover_angle_and_rest_orientation(sev, angle):
    _, r, d = run(scenario_type="rollover", vehicle_speed_kmh=80, severity=sev)
    assert d.kind == "rollover_detected"
    assert d.max_roll_deg == pytest.approx(angle, abs=5)
    assert abs(r.poses[-1].roll_deg) == pytest.approx(angle, abs=1)
    az = r.samples[-1]["sensor.accel.z"]
    assert az == pytest.approx(9.81 * math.cos(math.radians(angle)), abs=0.4)


def test_timeline_is_ordered_and_zeroed():
    _cfg, r, d = run(scenario_type="front_impact")
    tl = timeline(r, d, "INC-T")
    offs = [e.timestamp_offset_ms for e in tl]
    assert offs == sorted(offs)
    assert any(e.type == "impact_detected" and e.timestamp_offset_ms == 0 for e in tl)
    assert tl[0].type == "scenario_start" and tl[0].timestamp_offset_ms < 0


# --- damage ---------------------------------------------------------------------


def test_damage_follows_impact_zone():
    cfg, _, d = run(scenario_type="front_impact", severity="high")
    m = dmg_map(cfg, d)
    assert m["body.front_bumper"].category == "severe" and m["body.front_bumper"].zone == "direct"
    assert m["body.rear_bumper"].category == "none" and m["body.rear_bumper"].zone == "outside"
    cfg, _, d = run(scenario_type="rear_impact", vehicle_speed_kmh=0, other_vehicle_speed_kmh=90, severity="high")
    m = dmg_map(cfg, d)
    assert m["body.rear_bumper"].severity > m["body.front_bumper"].severity


def test_side_damage_on_struck_side_only():
    cfg, _, d = run(scenario_type="side_impact", impact_direction="left", impact_location="front",
                    other_vehicle_speed_kmh=80, severity="high")
    m = dmg_map(cfg, d)
    assert m["wheel.front_left"].severity > 0.3 and m["wheel.front_right"].category == "none"


def test_offset_shifts_damage():
    cfg, _, d = run(scenario_type="front_impact", severity="high", impact_location="left_offset")
    m = dmg_map(cfg, d)
    assert m["wheel.front_left"].severity > m["wheel.front_right"].severity


def test_damage_scales_with_severity():
    sev = [dmg_map(*run(scenario_type="front_impact", severity=s)[::2])["body.front_bumper"].severity
           for s in ("low", "medium", "high")]
    assert sev == sorted(sev) and sev[0] < sev[2]


def test_rollover_roof_damage():
    cfg, _, d = run(scenario_type="rollover", vehicle_speed_kmh=80, severity="high")
    assert dmg_map(cfg, d)["body.roof"].category == "severe"


# --- occupants (PRD §5.10 safety restrictions) ------------------------------------

FORBIDDEN = re.compile(
    r"(definitely injured|medically safe|unconscious|no emergency|is injured|is safe|not injured|uninjured)", re.IGNORECASE
)


def test_occupant_states():
    cfg, _, d = run(scenario_type="front_impact", severity="high",
                    occupancy={"driver": True, "front_passenger": True, "rear_left": True},
                    seatbelts={"front_passenger": "unfastened", "rear_left": "unknown"})
    occ = {o.seat_id: o for o in occupants(cfg, d, "INC-T")}
    assert occ["rear_right"].assessment == "no_assessment" and occ["rear_right"].occupancy == "unoccupied"
    assert occ["driver"].assessment == "potentially_high_risk_event"
    assert "Assistance recommended" in occ["driver"].message
    assert occ["front_passenger"].evidence["dynamics_score"] > occ["driver"].evidence["dynamics_score"]


def test_unknown_belt_is_uncertain_at_moderate_dynamics():
    cfg, _, d = run(scenario_type="rear_impact", vehicle_speed_kmh=0, other_vehicle_speed_kmh=60, severity="low",
                    seatbelts={"driver": "unknown"})
    occ = {o.seat_id: o for o in occupants(cfg, d, "INC-T")}
    assert occ["driver"].assessment == "uncertain" and "uncertain" in occ["driver"].message


def test_side_near_seat_scores_higher():
    cfg, _, d = run(scenario_type="side_impact", impact_direction="left")
    occ = {o.seat_id: o for o in occupants(cfg, d, "INC-T")}
    assert occ["driver"].evidence["impact_side"] == "near" and occ["front_passenger"].evidence["impact_side"] == "far"
    assert occ["driver"].evidence["dynamics_score"] > occ["front_passenger"].evidence["dynamics_score"]


@pytest.mark.parametrize("t", ["front_impact", "side_impact", "rear_impact", "rollover"])
@pytest.mark.parametrize("sev", ["low", "high"])
def test_no_forbidden_medical_claims(t, sev):
    kw = {"scenario_type": t, "severity": sev, "occupancy": {s: True for s in ("driver", "front_passenger", "rear_left", "rear_right")}}
    if t == "rear_impact":
        kw |= {"vehicle_speed_kmh": 0, "other_vehicle_speed_kmh": 70}
    if t == "rollover":
        kw |= {"vehicle_speed_kmh": 80}
    cfg, _, d = run(**kw)
    for o in occupants(cfg, d, "INC-T"):
        assert not FORBIDDEN.search(o.message), o.message
    assert incident_severity(cfg, d) in ("low", "medium", "high")


# --- API / state machine / persistence ----------------------------------------------


@pytest.fixture
def clean():
    get_store().clear()
    live = get_live()
    live.reset()
    crash = get_crash()
    crash.sims.clear()
    yield live, crash
    live.reset()


def create(**kw):
    body = {"scenario_type": "front_impact", "vehicle_speed_kmh": 60, "severity": "high"} | kw
    r = client.post("/api/v1/simulations", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_scenario_catalog():
    sc = {s["scenario_id"]: s for s in client.get("/api/v1/simulations/scenarios").json()}
    assert {"normal_v1", "front_impact_v1", "side_impact_v1", "rear_impact_v1", "rollover_v1"} <= set(sc)
    assert sc["side_impact_v1"]["directions"] == ["left", "right"]
    assert sc["rollover_v1"]["defaults"]["vehicle_speed_kmh"] == 80


def test_create_validation_422(clean):
    r = client.post("/api/v1/simulations", json={"scenario_type": "side_impact", "impact_direction": "front"})
    assert r.status_code == 422


def test_full_run_creates_incident_and_post_event_state(clean):
    live, _ = clean
    live.advance(100)
    before = client.get(f"/api/v1/vehicles/{VID}/health").json()["health_index"]
    sim = create()
    assert sim["state"] == "ready" and sim["simulation_id"].startswith("crash-")
    done = client.post(f"/api/v1/simulations/{sim['simulation_id']}/start").json()
    assert done["state"] == "completed" and done["progress"] == 1.0
    inc_id = done["incident_id"]
    assert inc_id == "INC-0001"

    inc = client.get(f"/api/v1/incidents/{inc_id}").json()
    assert inc["type"] == "simulated_collision" and inc["classification"] == "front_impact"
    assert inc["severity"] == "high" and inc["status"] == "new" and inc["source"] == "simulation"
    assert inc["metrics"]["delta_v_kmh"] > 50 and inc["seed"] == 12345 and "Simulated front impact" in inc["summary"]
    assert len(inc["damage"]) == 15 and len(inc["occupants"]) == 4 and inc["timeline"]
    assert "not structural or medical" in inc["uncertainty"]

    state = client.get(f"/api/v1/vehicles/{VID}/state").json()
    assert state["mode"] == "post_event" and state["active_incident_id"] == inc_id
    assert client.post(f"/api/v1/simulations/{LIVE}/start").status_code == 409

    h = client.get(f"/api/v1/vehicles/{VID}/health").json()
    bumper = next(c for c in h["components"] if c["component_id"] == "body.front_bumper")
    assert bumper["damage"] == "severe" and bumper["health_value"] == 98 - 60
    assert h["health_index"] < before

    # a second crash is refused while the vehicle is in its post-event state
    sim2 = create()
    assert client.post(f"/api/v1/simulations/{sim2['simulation_id']}/start").status_code == 409

    # resetting the live simulation clears the post-event state
    client.post(f"/api/v1/simulations/{LIVE}/reset")
    state = client.get(f"/api/v1/vehicles/{VID}/state").json()
    assert state["mode"] == "normal" and state["active_incident_id"] is None
    bumper = next(c for c in client.get(f"/api/v1/vehicles/{VID}/health").json()["components"]
                  if c["component_id"] == "body.front_bumper")
    assert bumper["damage"] is None and bumper["health_value"] == 98


def test_rerun_is_reproducible_and_list_ordering(clean):
    _live, _ = clean
    sim = create(scenario_type="side_impact", vehicle_speed_kmh=40, other_vehicle_speed_kmh=60)
    sid = sim["simulation_id"]
    a = client.post(f"/api/v1/simulations/{sid}/start").json()["incident_id"]
    assert client.post(f"/api/v1/simulations/{sid}/start").status_code == 409  # completed, not ready
    client.post(f"/api/v1/simulations/{LIVE}/reset")
    assert client.post(f"/api/v1/simulations/{sid}/reset").json()["state"] == "ready"
    b = client.post(f"/api/v1/simulations/{sid}/start").json()["incident_id"]
    ia, ib = (client.get(f"/api/v1/incidents/{x}").json() for x in (a, b))
    assert ia["metrics"] == ib["metrics"] and ia["damage"] == ib["damage"]

    r = client.get("/api/v1/incidents")
    assert [i["incident_id"] for i in r.json()] == [b, a] and r.headers["X-Total-Count"] == "2"
    assert client.get("/api/v1/incidents", params={"limit": 1, "offset": 1}).json()[0]["incident_id"] == a


def test_incident_sub_resources(clean):
    sim = create(scenario_type="rollover", vehicle_speed_kmh=80, severity="medium")
    inc_id = client.post(f"/api/v1/simulations/{sim['simulation_id']}/start").json()["incident_id"]
    tl = client.get(f"/api/v1/incidents/{inc_id}/timeline").json()
    assert any(e["type"] == "rollover_detected" and e["timestamp_offset_ms"] == 0 for e in tl)
    assert len(client.get(f"/api/v1/incidents/{inc_id}/damage").json()) == 15
    assert len(client.get(f"/api/v1/incidents/{inc_id}/occupants").json()) == 4

    rp = client.get(f"/api/v1/incidents/{inc_id}/replay").json()
    assert rp["sample_rate_hz"] == 100 and len(rp["t"]) == len(rp["poses"]) == 1000
    assert all(len(v) == len(rp["t"]) for v in rp["sensors"].values())
    assert min(rp["t"]) < 0 < max(rp["t"])  # shared event-relative clock
    assert abs(rp["poses"][-1]["roll_deg"]) == pytest.approx(180, abs=1)

    sig = client.get(f"/api/v1/incidents/{inc_id}/signals",
                     params={"sensor_ids": "sensor.gyro.x,sensor.accel.z", "from_ms": -100, "to_ms": 500}).json()
    assert set(sig["sensors"]) == {"sensor.gyro.x", "sensor.accel.z"} and len(sig["t"]) == 61
    assert client.get(f"/api/v1/incidents/{inc_id}/signals", params={"sensor_ids": "nope"}).status_code == 422

    assert client.patch(f"/api/v1/incidents/{inc_id}", json={"status": "under_review"}).json()["status"] == "under_review"
    assert client.get("/api/v1/incidents", params={"status": "under_review"}).json()[0]["incident_id"] == inc_id


def test_sub_threshold_bump_fails_with_explanation(clean):
    live, _ = clean
    sim = create(scenario_type="rear_impact", vehicle_speed_kmh=0, other_vehicle_speed_kmh=40, severity="low")
    r = client.post(f"/api/v1/simulations/{sim['simulation_id']}/start").json()
    assert r["state"] == "failed" and r["incident_id"] is None
    assert "below the 4 g detection threshold" in r["error"]
    assert live.collision_sim is None and live.incident_id is None  # vehicle not left in collision mode


def test_crash_endpoint_errors(clean):
    assert client.get("/api/v1/incidents/INC-9999").status_code == 404
    assert client.get("/api/v1/simulations/crash-9999").status_code == 404
    sim = create()
    assert client.post(f"/api/v1/simulations/{sim['simulation_id']}/pause").status_code == 409


def test_persistence_survives_new_store_instance(clean):
    from app.store import IncidentStore

    sim = create()
    inc_id = client.post(f"/api/v1/simulations/{sim['simulation_id']}/start").json()["incident_id"]
    fresh = IncidentStore(get_store().path)
    assert fresh.get(inc_id).incident_id == inc_id and fresh.replay(inc_id) is not None


def test_websocket_crash_events(clean):
    with TestClient(app) as c, c.websocket_connect(f"/ws/vehicles/{VID}/state") as ws:
        snap = ws.receive_json()
        assert "crash" in snap["payload"]
        sim = c.post("/api/v1/simulations", json={"scenario_type": "front_impact"}).json()
        c.post(f"/api/v1/simulations/{sim['simulation_id']}/start")
        states, incident = [], None
        for _ in range(60):
            msg = ws.receive_json()
            if msg["event_type"] == "crash_status":
                states.append(msg["payload"]["simulation"]["state"])
            if msg["event_type"] == "incident_created":
                incident = msg["payload"]["incident"]
                break
        order = ["ready", "running", "event_detected", "post_event", "replay", "completed"]
        assert [s for s in order if s in states] == order
        assert incident and incident["incident_id"].startswith("INC-")
