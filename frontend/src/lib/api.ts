import type {
  Anomaly,
  AnomalyStatus,
  Component,
  CrashConfig,
  CrashSimulationInfo,
  Incident,
  IncidentSignals,
  IncidentStatus,
  IncidentSummary,
  ReplayData,
  Scenario,
  FaultInfo,
  HealthHistory,
  IndicatorForecast,
  IndicatorTrend,
  MaintenanceSummary,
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
      // FastAPI validation errors: [{loc, msg}, ...]
      else if (Array.isArray(body.detail))
        detail = body.detail
          .map((d: { msg?: string }) => String(d.msg ?? "").replace(/^Value error, /, ""))
          .join("; ");
    } catch {}
    throw new ApiError(res.status >= 500 ? "API unavailable" : detail, res.status);
  }
  return res.json() as Promise<T>;
}

const get = <T>(path: string) => request<T>(path);
const send = <T>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) =>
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
  faults: () => get<FaultInfo[]>("/simulations/faults"),
  injectFault: (simId: string, faultId: string) =>
    send<SimulationInfo>("POST", `/simulations/${simId}/faults`, { fault_id: faultId }),
  clearFault: (simId: string, faultId: string) =>
    send<SimulationInfo>("DELETE", `/simulations/${simId}/faults/${encodeURIComponent(faultId)}`),
  anomalies: (vehicleId: string, status?: AnomalyStatus) =>
    get<Anomaly[]>(`/vehicles/${vehicleId}/anomalies${status ? `?status=${status}` : ""}`),
  maintenance: (vehicleId: string) => get<MaintenanceSummary>(`/vehicles/${vehicleId}/maintenance`),
  forecast: (componentId: string) =>
    get<IndicatorForecast[]>(`/components/${encodeURIComponent(componentId)}/forecast`),
  trend: (componentId: string) =>
    get<IndicatorTrend[]>(`/components/${encodeURIComponent(componentId)}/trend`),
  healthHistory: (componentId: string, windowS = 600) =>
    get<HealthHistory>(`/components/${encodeURIComponent(componentId)}/health/history?window_s=${windowS}`),
  scenarios: () => get<Scenario[]>("/simulations/scenarios"),
  createCrash: (config: CrashConfig) => send<CrashSimulationInfo>("POST", "/simulations", config),
  crashControl: (id: string, action: "start" | "reset") =>
    send<CrashSimulationInfo>("POST", `/simulations/${id}/${action}`),
  incidents: (limit = 50, offset = 0) => get<IncidentSummary[]>(`/incidents?limit=${limit}&offset=${offset}`),
  incident: (id: string) => get<Incident>(`/incidents/${encodeURIComponent(id)}`),
  replay: (id: string) => get<ReplayData>(`/incidents/${encodeURIComponent(id)}/replay`),
  setIncidentStatus: (id: string, status: IncidentStatus) =>
    send<Incident>("PATCH", `/incidents/${encodeURIComponent(id)}`, { status }),
  deleteIncident: async (id: string) => {
    const res = await fetch(`${BASE}/incidents/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { detail?: unknown };
        if (typeof body.detail === "string") detail = body.detail;
      } catch {}
      throw new ApiError(detail, res.status);
    }
  },
  /** History query (PRD §5.11): returns the page plus the total count. */
  searchIncidents: async (params: IncidentQuery) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    let res: Response;
    try {
      res = await fetch(`${BASE}/incidents?${qs}`, { cache: "no-store" });
    } catch {
      throw new ApiError("API unreachable");
    }
    if (!res.ok) throw new ApiError(res.status >= 500 ? "API unavailable" : `HTTP ${res.status}`, res.status);
    return {
      items: (await res.json()) as IncidentSummary[],
      total: Number(res.headers.get("X-Total-Count") ?? 0),
    };
  },
  exportUrl: (id: string, format: "json" | "csv") =>
    `${BASE}/incidents/${encodeURIComponent(id)}/export?format=${format}`,
  incidentSignals: (id: string, sensorIds: string[], fromMs?: number, toMs?: number) =>
    get<IncidentSignals>(
      `/incidents/${encodeURIComponent(id)}/signals?sensor_ids=${sensorIds.join(",")}` +
        (fromMs !== undefined ? `&from_ms=${fromMs}` : "") +
        (toMs !== undefined ? `&to_ms=${toMs}` : ""),
    ),
  dismissAnomaly: (id: string) =>
    send<Anomaly>("PATCH", `/anomalies/${encodeURIComponent(id)}`, { status: "dismissed" }),
};

export interface IncidentQuery {
  q?: string;
  classification?: string;
  severity?: string;
  status?: string;
  sort?: "timestamp" | "incident_id" | "severity" | "classification" | "status";
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
}
