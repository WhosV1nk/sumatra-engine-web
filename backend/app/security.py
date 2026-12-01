"""Deployment access control until real authentication lands (PRD §16).

When SUMATRA_PROXY_SECRET is set (e.g. on Render):

* REST: every /api/v1 request except GET /api/v1/health must carry the header
  X-Sumatra-Proxy-Secret. Only the Next.js server-side proxy (Vercel) knows
  the secret; it is never shipped to the browser.
* WebSocket: browsers cannot send that header, so the Next.js server issues a
  short-lived token = "<exp>.<hex hmac_sha256(secret, f'{vehicle_id}:{exp}')>"
  which the backend verifies here. The format is shared with
  frontend/src/lib/wsToken.ts (cross-checked by a test vector).

When the variable is unset (local development) everything stays open.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import time

SECRET_HEADER = "X-Sumatra-Proxy-Secret"
OPEN_PATHS = {"/api/v1/health"}  # platform health checks
WS_TOKEN_TTL_S = 3600


def proxy_secret() -> str | None:
    value = os.getenv("SUMATRA_PROXY_SECRET", "").strip()
    return value or None


def request_allowed(path: str, header_value: str | None) -> bool:
    secret = proxy_secret()
    if secret is None or not path.startswith("/api/v1") or path in OPEN_PATHS:
        return True
    return header_value is not None and hmac.compare_digest(header_value, secret)


def _sign(secret: str, vehicle_id: str, exp: int) -> str:
    return hmac.new(secret.encode(), f"{vehicle_id}:{exp}".encode(), hashlib.sha256).hexdigest()


def make_ws_token(secret: str, vehicle_id: str, now: float | None = None, ttl: int = WS_TOKEN_TTL_S) -> str:
    exp = int((now if now is not None else time.time()) + ttl)
    return f"{exp}.{_sign(secret, vehicle_id, exp)}"


def ws_token_valid(token: str | None, vehicle_id: str, now: float | None = None) -> bool:
    secret = proxy_secret()
    if secret is None:
        return True
    if not token or "." not in token:
        return False
    exp_s, sig = token.split(".", 1)
    try:
        exp = int(exp_s)
    except ValueError:
        return False
    if exp < (now if now is not None else time.time()):
        return False
    return hmac.compare_digest(sig, _sign(secret, vehicle_id, exp))
