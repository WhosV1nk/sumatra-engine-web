# API contract

Base path `/api/v1`. The schemas live in `backend/app/schemas.py` and are mirrored by hand in
`frontend/src/lib/types.ts`. When FastAPI is running, interactive docs are at http://localhost:8000/docs.

| Endpoint | Returns | Since |
|---|---|---|
| `GET /health` | `SystemHealth` (API liveness, versions) | S1 |
| `GET /vehicles` | `Vehicle[]` | S1 |
| `GET /vehicles/{id}` | `Vehicle` | S1 |
| `GET /vehicles/{id}/state` | `VehicleState`, including `simulation_id` and `simulation_active` | S1 / M2 |
| `GET /vehicles/{id}/components` | `Component[]`, each with its `sensor_ids` | S1 |
| `GET /vehicles/{id}/health` | `VehicleHealth`, including per-component assessments | S1 |
| `GET /vehicles/{id}/sensors` | `Sensor[]` with live status (`offline` until the simulation produces a value, then `simulated`) | S1 / M2 |
| `GET /vehicles/{id}/sensor-state` | `SensorState`: latest reading and status per sensor | M2 |
| `GET /components/{id}` | `Component` (added; not in PRD §12) | S1 |
| `GET /components/{id}/health` | `HealthAssessment` | S1 |
| `GET /sensors/{id}` | `Sensor` | S1 |
| `GET /sensors/{id}/history?window_s=60&max_points=600` | `SensorHistory` (`t` + value; stride-downsampled when over `max_points`) | M2 |
| `GET /simulations/scenarios` | `Scenario[]` (`normal_v1`) | M2 |
| `GET /simulations/{id}` | `SimulationInfo` (reproducibility record, PRD §13.4) | M2 |
| `PATCH /simulations/{id}` | body `{speed?: 0.1–20, seed?: int}`. Seed changes only at t=0 (otherwise 409) | M2 |
| `POST /simulations/{id}/start` · `/pause` · `/reset` | `SimulationInfo` | M2 |
| WS `/ws/vehicles/{id}/state` | event stream (below) | M2 |
| anomalies, maintenance, incidents, crash simulations | — | M3–M6 |

Unknown vehicle, component, sensor or simulation IDs return 404.

The live normal-mode simulation for a vehicle has id `live-{vehicle_id}` (e.g. `live-ST-001`), also given as
`VehicleState.simulation_id`. Crash simulations (M5) will be separate simulation resources. Reset returns to t=0 with
the same seed. It clears simulated readings and history only; configuration is untouched.

## WebSocket stream

Every message uses the PRD §12.8 envelope `{event_type, timestamp, vehicle_id, payload}`:

| `event_type` | When | `payload` |
|---|---|---|
| `snapshot` | on connect, and to resync a client that falls behind | `{simulation, sensor_state}` |
| `simulation_status` | start / pause / reset / speed / seed changes, and when sensors first report | `{simulation, statuses}` |
| `sensor_update` | every ~100 ms of wall time while running | `{simulation_id, sim_time, samples: [{t, values: {sensor_id: value}}]}` |

At speed N, each `sensor_update` batches about N ticks, so clients receive every sample. Readings are
timestamped as `sim_epoch + t`. `sim_epoch` is the wall time when the run first started after a reset.
The WebSocket is not authenticated yet (PRD §16, planned).

## Health (Sprint 1)

- Component values are **seeded** in the vehicle config (`method: baseline_seed_v1`). Confidence is `null`.
- Status bands: ≥90 normal · ≥75 attention · ≥50 degraded · <50 critical · missing = unknown.
- Vehicle index: `H = Σ wᵢHᵢ / Σ wᵢ` over components that have a value. `is_prototype: true` plus a
  disclaimer string go out on every response.
- Milestone 3 replaces the seed with rule-based assessments. The shapes stay the same.
