import type { Component, Sensor, Vehicle, VehicleHealth, VehicleState } from "./types";

const BASE = "/api/v1";

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

async function get<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { cache: "no-store" });
  } catch {
    throw new ApiError("API unreachable");
  }
  if (!res.ok) {
    // The Next proxy returns 500 when FastAPI is down.
    throw new ApiError(res.status >= 500 ? "API unavailable" : `HTTP ${res.status}`, res.status);
  }
  return res.json() as Promise<T>;
}

export const api = {
  vehicles: () => get<Vehicle[]>("/vehicles"),
  vehicleState: (id: string) => get<VehicleState>(`/vehicles/${id}/state`),
  components: (id: string) => get<Component[]>(`/vehicles/${id}/components`),
  vehicleHealth: (id: string) => get<VehicleHealth>(`/vehicles/${id}/health`),
  sensors: (id: string) => get<Sensor[]>(`/vehicles/${id}/sensors`),
};
