import { afterEach, describe, expect, it, vi } from "vitest";
import { apiOrigin, makeWsToken, signWs, wsOrigin } from "./wsToken";

// Same vector as backend/tests/test_security.py: both implementations must agree.
const VECTOR = {
  secret: "s3cret",
  vehicle: "ST-001",
  exp: 2_000_000_000,
  sig: "871bb2bd9c01ffd4dc951282cbe662c9ad27757c22211d9de994c06bbffcafd2",
};

describe("ws token", () => {
  it("matches the backend's HMAC", () => {
    expect(signWs(VECTOR.secret, VECTOR.vehicle, VECTOR.exp)).toBe(VECTOR.sig);
  });
  it("formats <exp>.<sig> with the TTL applied", () => {
    expect(makeWsToken(VECTOR.secret, VECTOR.vehicle, VECTOR.exp - 3600)).toBe(`${VECTOR.exp}.${VECTOR.sig}`);
  });
});

describe("origins", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("defaults to the local API", () => {
    vi.stubEnv("SUMATRA_API_ORIGIN", "");
    vi.stubEnv("SUMATRA_WS_ORIGIN", "");
    delete process.env.SUMATRA_API_ORIGIN;
    expect(apiOrigin()).toBe("http://127.0.0.1:8000");
    expect(wsOrigin()).toBe("ws://127.0.0.1:8000");
  });
  it("derives wss from an https API origin", () => {
    vi.stubEnv("SUMATRA_API_ORIGIN", "https://sumatra-api.onrender.com/");
    vi.stubEnv("SUMATRA_WS_ORIGIN", "");
    expect(apiOrigin()).toBe("https://sumatra-api.onrender.com");
    expect(wsOrigin()).toBe("wss://sumatra-api.onrender.com");
  });
  it("honours an explicit websocket origin", () => {
    vi.stubEnv("SUMATRA_API_ORIGIN", "https://a.example");
    vi.stubEnv("SUMATRA_WS_ORIGIN", "wss://b.example");
    expect(wsOrigin()).toBe("wss://b.example");
  });
});
