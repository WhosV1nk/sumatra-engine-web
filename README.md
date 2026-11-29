# SUMATRA — Digital Twin & Accident Intelligence

Internal engineering web platform. **V1 is simulation-only. No real vehicle data.**

Status: **Sprint 1 (Twin Foundation) complete.** See [docs/sprint-1.md](docs/sprint-1.md).

## Layout

```
backend/    Python 3.12+ · FastAPI · Pydantic — API + (later) simulation/intelligence engine
  app/main.py                    REST routes, base path /api/v1
  app/schemas.py                 API contract (PRD §11) — source of truth for JSON shapes
  app/registry.py                vehicle config loader + Sprint 1 baseline health
  app/data/vehicle_config_v1.json components, sensors, 3D node mapping, weights, seed health
  tests/                         pytest
frontend/   Next.js 16 · React 19 · TypeScript strict · Tailwind 4 · React Three Fiber · Zustand
  src/app/                       routes (one folder per primary nav page)
  src/components/twin/           3D viewer, procedural vehicle, Part/overlay system, component panel
  src/components/shell/          sidebar, top bar, data bootstrap
  src/lib/                       types (mirror of schemas.py), API client, store, status colours
docs/       sprint notes, component mapping, API contract
```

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

Open http://localhost:3000. Override the backend origin with `SUMATRA_API_ORIGIN`.

## Checks

```powershell
cd backend; .venv\Scripts\python -m pytest; .venv\Scripts\ruff check app tests
```

```powershell
cd frontend; npx tsc --noEmit; npm run lint
```

## Ground rules (PRD Part VII)

- The frontend never computes health or assessments; it renders what the API returns.
- Everything simulated is labelled as simulated.
- One milestone at a time; each feature has an acceptance check.
