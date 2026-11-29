# Sprint 1 — SUMATRA Twin Foundation

**Date:** 2026-11-29 · **Status:** complete

**Completion condition (PRD §28):** the website opens, shows a 3D vehicle, lets you rotate it, lets you
select mapped components, and shows a panel for the selected component. **Met.**

## Delivered

| # | Task | Result |
|---|---|---|
| 1 | Project repository | Monorepo: `backend/`, `frontend/`, `docs/` |
| 2 | Next.js + TypeScript | Next 16, React 19, TS strict, Tailwind 4, ESLint, Prettier |
| 3 | FastAPI | FastAPI + Pydantic, pytest, ruff |
| 4 | API contract | `schemas.py`, `types.ts` mirror, [api-contract.md](api-contract.md) |
| 5 | Dark engineering interface | Graphite tokens (PRD §9.2), Inter + JetBrains Mono |
| 6 | Navigation + overview | 9-item sidebar, top bar (vehicle, state, simulation, API link, SIMULATED badge), overview dashboard |
| 7 | 3D vehicle | Procedural placeholder model; node names follow PRD §10.2 |
| 8 | Orbit/zoom/camera | Orbit, pan, zoom, reset, 7 presets (iso, front, rear, left, right, top, interior), auto-fit to viewport |
| 9 | Component mapping | 15 components, 20 sensors, all from backend config. See [component-mapping.md](component-mapping.md) |
| 10 | Component selection | Raycast click + hover label, list selection, Esc to deselect, x-ray for internal parts |
| 11 | Component panel | Assessment, method, confidence, source, sensor evidence, plus empty states for anomalies, history and maintenance |
| 12 | Local test | See below |
| 13 | Documentation | This file, README, mapping, API contract |

Also delivered early: a health overlay (Milestone 1 scope), the sensor registry page, and error/empty/loading states.

## Test results

- Backend: `pytest` 19 passed (contract shape, 404s, mapping coverage vs PRD §5.2, weights sum to 1,
  status bands, weighted index, sensor→component integrity). `ruff` clean.
- Frontend: `tsc --noEmit` clean, `eslint` clean.
- Manual browser run (1440×900):
  - Overview loads its data from the API and shows index 90.2 (Normal) and the SIMULATED badge.
  - Twin: selected Suspension from the list → x-ray turned on automatically and the panel filled in.
  - Clicked Battery in 3D → selected (Degraded, 72).
  - Clicked the body side panel with x-ray off → nothing selected. The shell correctly hides internal parts.
  - Clicked the rear-left wheel in 3D → selected (Attention).
  - The Front, Left and Rear presets all work and the whole vehicle stays in frame.
  - Sensors page lists the registry. Clicking a component chip opens the twin with that component selected.
  - Stopped the API → the Overview shows "API unavailable" with Retry, and the top bar shows "API offline".

## Known issues / limitations

- **Placeholder geometry.** The procedural vehicle is not a production asset. Replace it with a Blender GLB
  (procedure in component-mapping.md).
- `types.ts` is maintained by hand. Generate it from FastAPI's OpenAPI schema before the contract grows.
- Health values are seeded constants, labelled as such in the UI and the API.
- There are no automated UI tests yet (PRD §22.3). Add Playwright in Milestone 2.
- The camera auto-fit runs when a preset is applied, not when the window is resized.
- No auth (PRD §16). It is planned. The CORS policy only allows `GET` from localhost:3000.
- Mobile: the sidebar collapses to a select menu. The 3D twin works but is not tuned for touch.

## Next: Milestone 2 (sensor simulation)

Deterministic seeded generator (correlated signals), sensor history endpoint, WebSocket
`/ws/vehicles/{id}/state`, charts, pause/reset/speed controls, and a Sensor-status overlay.
