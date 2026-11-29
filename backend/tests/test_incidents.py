"""Incident history: search, filter, sort, export, delete (PRD §5.11)."""

import csv
import io

import pytest
from fastapi.testclient import TestClient

from app.main import app, get_crash, get_live
from app.store import get_store

client = TestClient(app)
LIVE = "live-ST-001"


def make(**kw) -> str:
    body = {"scenario_type": "front_impact", "vehicle_speed_kmh": 60, "severity": "high"} | kw
    sim = client.post("/api/v1/simulations", json=body).json()
    inc = client.post(f"/api/v1/simulations/{sim['simulation_id']}/start").json()["incident_id"]
    client.post(f"/api/v1/simulations/{LIVE}/reset")  # leave post-event so the next crash can run
    return inc


@pytest.fixture(scope="module")
def incidents():
    get_store().clear()
    get_live().reset()
    get_crash().sims.clear()
    ids = {
        "front_high": make(),
        "side_med": make(scenario_type="side_impact", severity="medium", other_vehicle_speed_kmh=60),
        "rear_low": make(scenario_type="rear_impact", vehicle_speed_kmh=0, other_vehicle_speed_kmh=70, severity="low"),
        "roll_high": make(scenario_type="rollover", vehicle_speed_kmh=80, severity="high"),
    }
    client.patch(f"/api/v1/incidents/{ids['side_med']}", json={"status": "under_review"})
    yield ids
    get_store().clear()
    get_live().reset()


def ids_of(params=None):
    r = client.get("/api/v1/incidents", params=params or {})
    assert r.status_code == 200, r.text
    return [i["incident_id"] for i in r.json()], int(r.headers["X-Total-Count"])


def test_default_newest_first(incidents):
    got, total = ids_of()
    assert total == 4 and got[0] == incidents["roll_high"] and got[-1] == incidents["front_high"]


def test_filters(incidents):
    assert ids_of({"classification": "rollover"})[0] == [incidents["roll_high"]]
    assert ids_of({"status": "under_review"})[0] == [incidents["side_med"]]
    got, total = ids_of({"severity": "high"})
    assert total == 2 and set(got) == {incidents["front_high"], incidents["roll_high"]}
    assert ids_of({"classification": "rollover", "severity": "low"}) == ([], 0)


def test_search(incidents):
    assert ids_of({"q": incidents["rear_low"]})[0] == [incidents["rear_low"]]
    assert ids_of({"q": "side"})[0] == [incidents["side_med"]]
    assert ids_of({"q": "side impact"})[0] == [incidents["side_med"]]  # space matches underscore
    assert ids_of({"q": "zzz"}) == ([], 0)


def test_sort(incidents):
    got, _ = ids_of({"sort": "severity", "order": "desc"})
    sev = [client.get(f"/api/v1/incidents/{i}").json()["severity"] for i in got]
    assert sev == sorted(sev, key=["high", "medium", "low"].index)
    got, _ = ids_of({"sort": "timestamp", "order": "asc"})
    assert got[0] == incidents["front_high"]
    assert client.get("/api/v1/incidents", params={"sort": "drop table"}).status_code == 422


def test_pagination(incidents):
    page1, total = ids_of({"limit": 3, "offset": 0})
    page2, _ = ids_of({"limit": 3, "offset": 3})
    assert total == 4 and len(page1) == 3 and len(page2) == 1 and not set(page1) & set(page2)


def test_export_json(incidents):
    r = client.get(f"/api/v1/incidents/{incidents['front_high']}/export")
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/json")
    assert f'filename="{incidents["front_high"]}.json"' in r.headers["content-disposition"]
    body = r.json()
    assert body["incident"]["incident_id"] == incidents["front_high"]
    assert len(body["replay"]["t"]) == 1000 and "not structural or medical" in body["disclaimer"]


def test_export_csv(incidents):
    r = client.get(f"/api/v1/incidents/{incidents['roll_high']}/export", params={"format": "csv"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(r.text)))
    header = rows[0]
    assert header[:7] == ["t_s", "x_m", "y_m", "heading_deg", "roll_deg", "pitch_deg", "speed_kmh"]
    assert "sensor.accel.x [m/s2]" in header and header[-2:] == ["gps_lat", "gps_lon"]
    assert "sensor.seat_belt [bool]" not in header  # non-numeric sensors are excluded
    assert len(rows) == 1001
    t = [float(r[0]) for r in rows[1:]]
    assert min(t) < 0 < max(t)
    assert abs(float(rows[-1][header.index("roll_deg")])) == pytest.approx(360, abs=1)
    assert client.get(f"/api/v1/incidents/{incidents['roll_high']}/export", params={"format": "xml"}).status_code == 422


def test_delete_guards_active_incident_then_deletes():
    get_live().reset()
    sim = client.post("/api/v1/simulations", json={"scenario_type": "front_impact"}).json()
    inc = client.post(f"/api/v1/simulations/{sim['simulation_id']}/start").json()["incident_id"]
    assert client.delete(f"/api/v1/incidents/{inc}").status_code == 409  # vehicle still post-event
    client.post(f"/api/v1/simulations/{LIVE}/reset")
    assert client.delete(f"/api/v1/incidents/{inc}").status_code == 204
    assert client.get(f"/api/v1/incidents/{inc}").status_code == 404
    assert client.get(f"/api/v1/incidents/{inc}/replay").status_code == 404  # replay removed with it
    assert client.delete(f"/api/v1/incidents/{inc}").status_code == 404
