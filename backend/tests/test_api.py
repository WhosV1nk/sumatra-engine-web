import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.registry import get_registry, status_for, weighted_health
from app.schemas import HealthStatus

client = TestClient(app)
VID = "ST-001"

# Component IDs from PRD §5.2 that the 3D model must expose.
PRD_COMPONENTS = {
    "body.front_bumper", "body.rear_bumper", "body.hood",
    "wheel.front_left", "wheel.front_right", "wheel.rear_left", "wheel.rear_right",
    "powertrain.engine", "electrical.battery", "braking.system",
    "suspension.system", "steering.system", "cabin", "structure.chassis",
}


def test_system_health():
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_vehicle_is_simulated():
    r = client.get(f"/api/v1/vehicles/{VID}")
    assert r.status_code == 200
    assert r.json()["data_source"] == "simulation"


def test_unknown_vehicle_404():
    assert client.get("/api/v1/vehicles/NOPE/components").status_code == 404


def test_components_cover_prd_mapping():
    comps = client.get(f"/api/v1/vehicles/{VID}/components").json()
    ids = {c["component_id"] for c in comps}
    assert PRD_COMPONENTS <= ids
    nodes = [c["mapped_3d_node"] for c in comps]
    assert len(nodes) == len(set(nodes))


def test_component_detail_lists_sensors():
    c = client.get("/api/v1/components/suspension.system").json()
    assert "sensor.suspension_vibration" in c["sensor_ids"]


def test_unknown_component_404():
    assert client.get("/api/v1/components/body.spoiler/health").status_code == 404


def test_vehicle_health_is_labelled_prototype():
    h = client.get(f"/api/v1/vehicles/{VID}/health").json()
    assert h["is_prototype"] is True
    assert h["source"] == "simulation"
    assert "Not a certified" in h["disclaimer"]
    assert 0 <= h["health_index"] <= 100
    assert len(h["components"]) == len(get_registry().components)


def test_weights_sum_to_one():
    assert sum(get_registry().weights.values()) == pytest.approx(1.0)


@pytest.mark.parametrize(
    "value,status",
    [(100, "normal"), (90, "normal"), (89.9, "attention"), (75, "attention"),
     (74, "degraded"), (50, "degraded"), (49, "critical"), (0, "critical"), (None, "unknown")],
)
def test_status_bands(value, status):
    assert status_for(value) == HealthStatus(status)


def test_weighted_health_renormalises():
    assert weighted_health({"a": 100, "b": 50}, {"a": 0.5, "b": 0.5}) == 75
    # missing component is excluded, remaining weights renormalised
    assert weighted_health({"a": 80}, {"a": 0.25, "b": 0.75}) == 80


def test_sensor_mapping_references_real_components():
    reg = get_registry()
    for s in reg.sensors.values():
        assert s.status == "simulated"
        assert set(s.component_ids) <= reg.components.keys()
