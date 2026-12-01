# SUMATRA — Digital Twin & Accident Intelligence

Internal engineering web platform. **V1 is simulation-only. No real vehicle data.**

Status: **Milestone 6 (Incident Analysis) complete.** Milestone notes:
[sprint-1](docs/sprint-1.md) · [milestone-2](docs/milestone-2.md) · [milestone-3](docs/milestone-3.md) ·
[milestone-4](docs/milestone-4.md) · [milestone-5](docs/milestone-5.md) · [milestone-6](docs/milestone-6.md).

## Layout

```
backend/    Python 3.12+ · FastAPI · Pydantic — API + (later) simulation/intelligence engine
  app/main.py                    REST routes, base path /api/v1
  app/schemas.py                 API contract (PRD §11) — source of truth for JSON shapes
  app/registry.py                vehicle config loader + Sprint 1 baseline health
  app/sim/engine.py              deterministic sensor simulator (pure, no I/O)
  app/sim/live.py                live simulation runner: pipeline, controls, WebSocket fan-out
  app/intel/                     validation, anomaly rules, health assessment, trend forecasts
  app/crash/                     crash generator, event engine, damage/occupant assessment, runner
  app/store.py                   SQLite incident + replay store (SUMATRA_DB)
  app/data/vehicle_config_v1.json components, sensors, 3D node mapping, weights, seed health
  app/data/crash_model_v1.json   crash scenario model parameters
  tests/                         pytest
frontend/   Next.js 16 · React 19 · TypeScript strict · Tailwind 4 · React Three Fiber · Zustand
  src/app/                       routes (one folder per primary nav page)
  src/components/twin/           3D viewer, procedural vehicle, Part/overlay system, component panel
  src/components/sensors/        simulation controls, sensor charts, focus chart
  src/components/health/         anomaly detail/evidence, fault injection panel
  src/components/maintenance/    forecast charts, recommendation cards
  src/components/crash/          scenario form, state machine, incident result
  src/components/incident/       incident analysis, replay controls, synced charts, shared panels
  src/lib/replay*.ts             replay clock/sampling (unit-tested) and the separate replay store
  src/components/shell/          sidebar, top bar, data bootstrap
  src/lib/                       types (mirror of schemas.py), API client, store, status colours
docs/       sprint notes, component mapping, API contract
```

## Deploy

Frontend on **Vercel**, backend on **Render** (a Docker container: the live simulation needs a long-running process
and WebSockets, which Vercel's serverless functions can't host). Step-by-step guide:
[docs/deployment.md](docs/deployment.md).

## Run locally

Backend (port 8000):

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -e ".[dev]"
.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

Frontend (port 3000; proxies `/api/v1/*` to the backend):

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. No environment variables are needed locally. See `frontend/.env.example` and
`backend/.env.example` for the deployment settings.

## Checks

```powershell
cd backend; .venv\Scripts\python -m pytest; .venv\Scripts\ruff check app tests
```

```powershell
cd frontend; npx tsc --noEmit; npm run lint; npm test
```

Production build check:

```powershell
cd frontend; npm run build
```

## Ground rules (PRD Part VII)

- The frontend never computes health or assessments; it renders what the API returns.
- Everything simulated is labelled as simulated.
- One milestone at a time; each feature has an acceptance check.
