# API contract

Base path `/api/v1`. The schemas live in `backend/app/schemas.py` and are mirrored by hand in
`frontend/src/lib/types.ts`. When FastAPI is running, interactive docs are at http://localhost:8000/docs.

| Endpoint | Returns | Since |
|---|---|---|
| `GET /health` | `SystemHealth` (API liveness, versions) | S1 |
| `GET /vehicles` | `Vehicle[]` | S1 |
| `GET /vehicles/{id}` | `Vehicle` | S1 |
| `GET /vehicles/{id}/state` | `VehicleState`, including `simulation_id`, `simulation_active` and `mode` (`normal` or `anomaly`) | S1 / M2 / M3 |
| `GET /vehicles/{id}/components` | `Component[]`, each with its `sensor_ids` | S1 |
| `GET /vehicles/{id}/health` | `VehicleHealth` from the intelligence engine (baseline − anomaly penalties) | S1 / M3 |
| `GET /vehicles/{id}/sensors` | `Sensor[]` with live status: `offline` (no or missing samples), `invalid`, `degraded` (flagged by a consistency rule) or `simulated` | S1 / M2 / M3 |
| `GET /vehicles/{id}/sensor-state` | `SensorState`: latest reading and status per sensor | M2 |
| `GET /components/{id}` | `Component` (added; not in PRD §12) | S1 |
| `GET /components/{id}/health` | `HealthAssessment` (baseline, confidence, data quality, anomaly ids, recommendation) | S1 / M3 |
| `GET /components/{id}/health/history?window_s=600` | `HealthHistory`: 1 s samples of health, status and confidence | M4 |
| `GET /components/{id}/trend` | `IndicatorTrend[]`: 1 s indicator samples plus the robust fit | M4 |
| `GET /components/{id}/forecast` | `IndicatorForecast[]`: state, ETA with range, risk, confidence, projection, assumptions | M4 |
| `GET /vehicles/{id}/maintenance` | `MaintenanceSummary`: component risks, recommendations, disclaimer | M4 |
| `GET /vehicles/{id}/anomalies?status=` | `Anomaly[]`, newest first | M3 |
| `GET /anomalies/{id}` | `Anomaly` with evidence | M3 |
| `PATCH /anomalies/{id}` | body `{status: "dismissed"}`. Other states follow the data (422). Already closed → 409 | M3 |
| `GET /sensors/{id}` | `Sensor` | S1 |
| `GET /sensors/{id}/history?window_s=60&max_points=600` | `SensorHistory` (`t` + value; stride-downsampled when over `max_points`) | M2 |
| `GET /simulations/scenarios` | `Scenario[]`: `normal_v1`, plus 4 crash scenarios with directions, locations and defaults | M2 / M5 |
| `POST /simulations` | body `CrashConfig` (+ `scenario_id`) → `CrashSimulationInfo` in state `ready` (201); invalid config 422 | M5 |
| `GET /simulations/{id}` | `SimulationInfo` (live) or `CrashSimulationInfo` (`crash-…`) | M2 / M5 |
| `PATCH /simulations/{id}` | body `{speed?: 0.1–20, seed?: int}`. Seed changes only at t=0 (otherwise 409) | M2 |
| `POST /simulations/{id}/start` · `/pause` · `/reset` | live: `SimulationInfo` (start → 409 while the vehicle is post-event). Crash: start runs the state machine; pause → 409; reset → `ready` | M2 / M5 |
| `GET /simulations/faults` | `FaultInfo[]`: catalogue of injectable simulated faults | M3 |
| `POST /simulations/{id}/faults` | body `{fault_id}`. Injects at the current sim time | M3 |
| `DELETE /simulations/{id}/faults/{fault_id}` | clears a fault | M3 |
| WS `/ws/vehicles/{id}/state` | event stream (below) | M2 |
| `GET /incidents?q=&classification=&severity=&status=&vehicle_id=&sort=&order=&limit=&offset=` | `IncidentSummary[]`; `X-Total-Count` header. `sort` ∈ timestamp, incident_id, severity, classification, status | M5 / M6 |
| `GET /incidents/{id}` | `Incident`: record, metrics, summary, uncertainty, damage, occupants, timeline | M5 |
| `PATCH /incidents/{id}` | body `{status}`: new · under_review · completed · archived | M5 |
| `GET /incidents/{id}/timeline` · `/damage` · `/occupants` | sub-resources | M5 |
| `GET /incidents/{id}/replay` | `ReplayData`: 100 Hz columnar sensors, poses and markers on the event-relative clock | M5 |
| `GET /incidents/{id}/signals?sensor_ids=a,b&from_ms=&to_ms=` | `IncidentSignals` window | M5 |
| `DELETE /incidents/{id}` | 204; simulated records only (403 otherwise); 409 while it is the vehicle's active post-event incident | M6 |
| `GET /incidents/{id}/export?format=json\|csv` | download: JSON (incident + replay + disclaimer) or CSV (pose, numeric sensors with units, GPS) | M6 |

Unknown vehicle, component, sensor, simulation, anomaly or fault IDs return 404.

The live normal-mode simulation for a vehicle has id `live-{vehicle_id}` (e.g. `live-ST-001`), also given as
`VehicleState.simulation_id`. Crash simulations (M5) will be separate simulation resources. Reset returns to t=0 with
the same seed. It clears simulated readings and history only; configuration is untouched.

## WebSocket stream

Every message uses the PRD §12.8 envelope `{event_type, timestamp, vehicle_id, payload}`:

| `event_type` | When | `payload` |
|---|---|---|
| `snapshot` | on connect, and to resync a client that falls behind | `{simulation, sensor_state, health, anomalies, maintenance, crash}` |
| `simulation_status` | start / pause / reset / speed / seed changes, and when sensors first report | `{simulation, statuses}` |
| `sensor_update` | every ~100 ms of wall time while running | `{simulation_id, sim_time, samples: [{t, values: {sensor_id: value}}]}` (valid samples only) |
| `anomaly_update` | an anomaly opens, escalates, is promoted, resolves or is dismissed | `{anomaly}` |
| `health_update` | any component's health, confidence or anomaly list changes | `{health}` |
| `sensor_status` | any sensor's status changes | `{statuses}` |
| `maintenance_update` | a recommendation opens, closes or materially changes, or a component risk changes | `MaintenanceSummary` |
| `crash_status` | crash simulation state or progress changes | `{simulation: CrashSimulationInfo}` |
| `incident_created` | a crash simulation completes | `{incident: Incident}` |

At speed N, each `sensor_update` batches about N ticks, so clients receive every sample. Readings are
timestamped as `sim_epoch + t`. `sim_epoch` is the wall time when the run first started after a reset.
The WebSocket is not authenticated yet (PRD §16, planned).

## Health (Milestone 3, `rule_based_v1`)

- `Hᵢ = clamp(baselineᵢ − Σ penalty(severity of open anomalies on i), 0, 100)`. The penalties are low 8, medium 20
  and high 40 (`anomaly_rules.severity_penalty`). Dismissed anomalies carry no penalty.
- `baselineᵢ` is the configured starting condition (`baseline_health` in the vehicle config).
- Confidence = `0.5 + 0.4 × (share of the component's sensors with a valid latest sample)`, or 0.5 when the component
  has no sensors. It measures data coverage, not accuracy.
- Status bands: ≥90 normal · ≥75 attention · ≥50 degraded · <50 critical · missing = unknown.
- Vehicle index: `H = Σ wᵢHᵢ / Σ wᵢ`. `is_prototype: true` plus a disclaimer go out on every response.

## Signal validation and rules

| Rule | Fires when | Component | Severity |
|---|---|---|---|
| `missing` | no sample for ≥ 1 s | sensor's first component | medium |
| `invalid` | wrong type, NaN/inf or outside the physical range for ≥ 0.3 s | sensor's first component | medium |
| `range` | outside the operating range for ≥ 1 s (engine temp, battery V/temp, speed) | sensor's first component | by exceedance: <5 % low, <15 % medium, else high |
| `hard_deceleration` | accel.x < −5.5 m/s² for ≥ 0.2 s | chassis | medium; high below −8 |
| `vibration` | vibration > 2.5× (0.15 + 0.012·v) for ≥ 5 s | suspension | medium; high ≥ 3.2× |
| `wheel_speed_consistency` | wheel deviates from vehicle speed by more than max(3 km/h, 15 %) for ≥ 2 s at > 10 km/h | that wheel | medium |

Invalid samples never reach history, charts or range rules.

## Predictive maintenance (Milestone 4, `theil_sen_linear_v1`)

- Indicators and parameters are in `vehicle_config_v1.json → predictive`.
- A forecast requires: ≥ 45 samples, t ≥ 4, R² ≥ 0.6, a slope toward the limit in each third of the 60 s window, and an
  estimated plateau beyond the limit. Otherwise the state is `stable` or `levelling_off` and the risk is `low`.
- Risk: ETA ≤ 60 s `high`, ≤ 300 s `medium`, otherwise `low`. Past the limit `exceeded`. No indicator or no data
  `none`.
- Recommendations close 30 s after their indicator's risk falls back to low.
- All times are simulated seconds. Forecasts are illustrative, not validated predictions.

## Crash simulation (Milestone 5, `crash_model_v1`)

- Parameters are in `app/data/crash_model_v1.json`. Signals are 100 Hz. Event zero is *detected*: horizontal
  acceleration over 4 g for 2 samples, or roll rate over 100 °/s for 0.1 s.
- Incident severity: Δv ≥ 30 km/h high, ≥ 15 medium, otherwise low. Rollover: ≥ 180° high, otherwise medium.
- Damage: zone weight × location modifier × intensity (Δv / 50 km/h, or roll angle). Thresholds: 0.12 minor,
  0.4 moderate, 0.7 severe.
- In the post-event state the live mode is `post_event`, the live start returns 409, and health is reduced by damage
  (minor 15, moderate 35, severe 60). Resetting the live simulation clears it.
- Incidents and replays are stored in SQLite (`SUMATRA_DB`, default `backend/data/sumatra.db`).
