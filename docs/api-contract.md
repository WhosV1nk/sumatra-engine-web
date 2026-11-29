# API contract — Sprint 1

Base path `/api/v1`. The schemas live in `backend/app/schemas.py` and are mirrored by hand in
`frontend/src/lib/types.ts`. When FastAPI is running, interactive docs are at http://localhost:8000/docs.

| Endpoint | Returns | Status |
|---|---|---|
| `GET /health` | `SystemHealth` (API liveness, versions) | ✅ |
| `GET /vehicles` | `Vehicle[]` | ✅ |
| `GET /vehicles/{id}` | `Vehicle` | ✅ |
| `GET /vehicles/{id}/state` | `VehicleState` | ✅ |
| `GET /vehicles/{id}/components` | `Component[]`, each with its `sensor_ids` | ✅ |
| `GET /vehicles/{id}/health` | `VehicleHealth`, including per-component assessments | ✅ |
| `GET /vehicles/{id}/sensors` | `Sensor[]`, registry only with no readings | ✅ |
| `GET /components/{id}` | `Component` | ✅ (added; not in PRD §12) |
| `GET /components/{id}/health` | `HealthAssessment` | ✅ |
| `GET /sensors/{id}` | `Sensor` | ✅ |
| `GET /sensors/{id}/history`, `/vehicles/{id}/sensor-state`, WS `/ws/vehicles/{id}/state` | — | Milestone 2 |
| anomalies, maintenance, simulations, incidents | — | Milestones 3–6 |

Unknown vehicle, component or sensor IDs return 404.

## Health (Sprint 1)

- Component values are **seeded** in the vehicle config (`method: baseline_seed_v1`). Confidence is `null`.
- Status bands: ≥90 normal · ≥75 attention · ≥50 degraded · <50 critical · missing = unknown.
- Vehicle index: `H = Σ wᵢHᵢ / Σ wᵢ` over components that have a value. `is_prototype: true` plus a
  disclaimer string go out on every response.
- Milestone 3 replaces the seed with rule-based assessments. The shapes stay the same.
