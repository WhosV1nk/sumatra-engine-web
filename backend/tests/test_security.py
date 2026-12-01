"""Deployment access control: proxy secret on REST, signed tokens on the WebSocket."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app import security
from app.main import app

client = TestClient(app)
SECRET = "s3cret"

# Shared with frontend/src/lib/wsToken.test.ts: both sides must produce this.
VECTOR = ("ST-001", 2_000_000_000, "871bb2bd9c01ffd4dc951282cbe662c9ad27757c22211d9de994c06bbffcafd2")


@pytest.fixture
def secured(monkeypatch):
    monkeypatch.setenv("SUMATRA_PROXY_SECRET", SECRET)


def test_open_without_secret_configured(monkeypatch):
    monkeypatch.delenv("SUMATRA_PROXY_SECRET", raising=False)
    assert client.get("/api/v1/vehicles").status_code == 200


def test_rest_requires_secret_header(secured):
    assert client.get("/api/v1/vehicles").status_code == 401
    assert client.get("/api/v1/vehicles", headers={security.SECRET_HEADER: "wrong"}).status_code == 401
    assert client.get("/api/v1/vehicles", headers={security.SECRET_HEADER: SECRET}).status_code == 200
    assert client.post("/api/v1/simulations/live-ST-001/start").status_code == 401  # controls too


def test_health_stays_open_for_platform_checks(secured):
    assert client.get("/api/v1/health").status_code == 200


def test_token_vector_matches_frontend():
    vehicle, exp, sig = VECTOR
    assert security._sign(SECRET, vehicle, exp) == sig
    assert security.make_ws_token(SECRET, vehicle, now=exp - 3600) == f"{exp}.{sig}"


def test_token_validation(secured):
    tok = security.make_ws_token(SECRET, "ST-001", now=1000)
    assert security.ws_token_valid(tok, "ST-001", now=1001)
    assert not security.ws_token_valid(tok, "ST-001", now=1000 + 3601)  # expired
    assert not security.ws_token_valid(tok, "ST-002", now=1001)  # other vehicle
    assert not security.ws_token_valid(tok.replace(".", ".0", 1), "ST-001", now=1001)  # tampered
    assert not security.ws_token_valid(None, "ST-001")
    assert not security.ws_token_valid("garbage", "ST-001")
    assert not security.ws_token_valid("x.y", "ST-001")


def test_websocket_rejects_missing_token_and_accepts_valid(secured):
    with pytest.raises(WebSocketDisconnect) as exc, client.websocket_connect("/ws/vehicles/ST-001/state") as ws:
        ws.receive_json()
    assert exc.value.code == 4401
    tok = security.make_ws_token(SECRET, "ST-001")
    with client.websocket_connect(f"/ws/vehicles/ST-001/state?token={tok}") as ws:
        assert ws.receive_json()["event_type"] == "snapshot"
