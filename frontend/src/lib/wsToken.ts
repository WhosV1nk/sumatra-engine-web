import { createHmac } from "node:crypto";

/**
 * Short-lived WebSocket token, verified by backend/app/security.py:
 *   "<exp>.<hex hmac_sha256(secret, `${vehicleId}:${exp}`)>"
 * Server-side only: the secret never reaches the browser.
 */
export const WS_TOKEN_TTL_S = 3600;

export function signWs(secret: string, vehicleId: string, exp: number): string {
  return createHmac("sha256", secret).update(`${vehicleId}:${exp}`).digest("hex");
}

export function makeWsToken(
  secret: string,
  vehicleId: string,
  nowS = Date.now() / 1000,
  ttl = WS_TOKEN_TTL_S,
) {
  const exp = Math.floor(nowS + ttl);
  return `${exp}.${signWs(secret, vehicleId, exp)}`;
}

/** Backend origin for server-side calls (Vercel: set SUMATRA_API_ORIGIN). */
export function apiOrigin(): string {
  return (process.env.SUMATRA_API_ORIGIN ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
}

/** WebSocket origin the browser should use: explicit override, else derived from the API origin. */
export function wsOrigin(): string {
  const explicit = process.env.SUMATRA_WS_ORIGIN?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  return apiOrigin().replace(/^http/, "ws");
}
