import type {
  Component,
  Sensor,
  SensorHistory,
  SimulationInfo,
  Vehicle,
  VehicleHealth,
  VehicleState,
} from "./types";

const BASE = "/api/v1";

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { cache: "no-store", ...init });
  } catch {
    throw new ApiError("API unreachable");
  }
  if (!res.ok) {
    // The Next proxy returns 500 when FastAPI is down.
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (typeof body.detail === "string") detail = body.detail;
    } catch {}
    throw new ApiError(res.status >= 500 ? "API unavailable" : detail, res.status);
  }
  return res.json() as Promise<T>;
}

const get = <T>(path: string) => request<T>(path);
const send = <T>(method: "POST" | "PATCH", path: string, body?: unknown) =>
  request<T>(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

export const api = {
  vehicles: () => get<Vehicle[]>("/vehicles"),
  vehicleState: (id: string) => get<VehicleState>(`/vehicles/${id}/state`),
  components: (id: string) => get<Component[]>(`/vehicles/${id}/components`),
  vehicleHealth: (id: string) => get<VehicleHealth>(`/vehicles/${id}/health`),
  sensors: (id: string) => get<Sensor[]>(`/vehicles/${id}/sensors`),
  sensorHistory: (id: string, windowS = 120, maxPoints = 1200) =>
    get<SensorHistory>(
      `/sensors/${encodeURIComponent(id)}/history?window_s=${windowS}&max_points=${maxPoints}`,
    ),
  simulation: (id: string) => get<SimulationInfo>(`/simulations/${id}`),
  simControl: (id: string, action: "start" | "pause" | "reset") =>
    send<SimulationInfo>("POST", `/simulations/${id}/${action}`),
  simUpdate: (id: string, body: { speed?: number; seed?: number }) =>
    send<SimulationInfo>("PATCH", `/simulations/${id}`, body),
};
