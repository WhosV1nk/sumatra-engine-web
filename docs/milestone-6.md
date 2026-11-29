# Milestone 6 — Incident Analysis

**Date:** 2026-11-29 · **Status:** complete

**Deliverable (PRD §20):** an accident intelligence interface. **Met.**

## Delivered

| PRD task | Result |
|---|---|
| Incident list | **Event History** (`/history`) with the PRD §5.11 columns, search, filters (event, severity, status), sortable headers, paging (10 per page), JSON/CSV export per row, and delete of simulated records with a confirm step (the active post-event incident is protected) |
| Incident detail | **Incident Analysis** (`/incidents/[id]`, and `/incidents` opens the latest) in the PRD §5.8 panel layout: header (ID, time, classification, severity, editable status, export), replay twin, sensor timeline, event timeline, damage, passengers, evidence, summary |
| Event timeline | Chronological markers on the event clock. The current marker follows the replay, and clicking a marker seeks to it |
| Sensor replay data | Served from the stored replay dataset (100 Hz). It is never regenerated (PRD §14.3) |
| Replay controller | Play/pause, restart, scrubber with marker ticks, previous/next marker, speed 0.1–2×, pre-event / event (0.1× slow motion) / post-event jumps |
| Damage visualisation | The replay twin's damage overlay appears when the clock passes t = 0, and the damage list is greyed out before then |
| Passenger assessment | Shared panel (PRD §5.10 wording) on the incident page and the simulator result |

### Replay synchronisation (PRD §5.9, §14.2)

One event-relative clock (`t`, 0 at detection) drives everything:

- **Twin pose:** the `ReplayRig` reads `t` imperatively every frame, with no React renders. It applies heading, pitch
  and roll (Euler `YZX`) about a 0.7 m centre-of-mass pivot, and scrolls the ground grid to show motion.
- **Charts:** a throttled `cursor` (~12 Hz) drives the chart cursors, value readouts, current marker, phase and damage
  visibility.
- **Clicking a chart** pauses and seeks there. Charts are memoised, and only a cursor overlay re-renders.
- **Separate state:** replay state is a separate zustand store (`replayStore.ts`), so it can never touch the live
  vehicle (PRD §15.2).

The clock measures elapsed time with `performance.now()`, not rAF timestamps. It credits the final partial frame on
pause and pauses when the tab is hidden. Measured playback speeds: 0.248× / 1.000× / 1.975× for 0.25× / 1× / 2×, even in
an environment with irregular animation frames.

### Backend additions

- `GET /incidents`: `q` (ID, event or vehicle; spaces match underscores), `classification`, `severity`, `status`,
  `sort` (whitelisted: timestamp, incident_id, severity, classification, status), `order`.
- `GET /incidents/{id}/export?format=json|csv`: a download with `Content-Disposition`. JSON is the full incident, replay
  and disclaimer. CSV is event-relative pose columns, every numeric sensor with its unit, and GPS lat/lon.
- `DELETE /incidents/{id}`: simulated records only. 409 if it is the vehicle's active post-event incident. The replay
  cascades with it.

## Test results

- Backend `pytest`: **164 passed** (8 new): default order, filters, search (including space → underscore), sort (plus
  rejection of non-whitelisted keys), paging, JSON/CSV export contents and headers, and delete with the active-incident
  guard and replay cascade.
- Frontend: **Vitest added** (first frontend unit tests): **11 passed** for the replay library (binary-search sampling,
  interpolation, phases, phase jumps, marker navigation, clock advance, damage gating).
- `tsc`, `eslint`, `ruff` clean. **`next build` passes.** `/incidents/[id]` is a partial prerender. The Sidebar/TopBar
  `usePathname` reads are wrapped in `<Suspense>`, as Cache Components requires for dynamic routes.
- Browser run (PRD §22.4 steps 17–20):
  - History: filtering by "high" showed 2 of 3 records.
  - INC-0003 rollover replay: at t = +450 ms the twin was rolled ~150° with the damage overlay on, the readout showed
    the Event phase, roll 151° and 66.8 km/h, the current marker was "Rollover detected", and roll rate read 350 °/s.
  - Playback speed was exact. "Event" jumped to −0.25 s at 0.1×. Clicking "Roll completed" seeked to +1028 ms with the
    marker highlighted.
  - Export JSON/CSV downloads worked through the proxy, and delete with confirm worked.

## Known issues / limitations

- No auth yet: deletion is limited to simulated records but not role-gated (TODO noted in code; PRD §16).
- The rollover "roll completed" marker time is estimated from the roll rate (about ±30 ms).
- The replay twin uses the placeholder geometry; ground motion is shown by the scrolling grid, not a road scene.
- Bulk export and multi-select delete are not implemented (single record only).
- A dev-only `window.__replay` handle exists for debugging. It is absent in production builds.
- Still open: Playwright end-to-end tests and the real 3D model.

## Next: Milestone 7 (Integration & Polish)

The end-to-end demo scenario (PRD §22.4) as an automated test, UX polish, performance, error-state review,
documentation, and a scripted demo flow.
