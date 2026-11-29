# Milestone 5 — Crash Simulator

**Date:** 2026-11-29 · **Status:** complete

**Deliverable (PRD §20):** a simulated crash event. **Met.**

```
CrashConfig ─► generator (100 Hz) ─► event engine (detects t = 0) ─► metrics + timeline
                                                    └─► damage + occupant assessments ─► Incident + ReplayData ─► SQLite
                                                                                      └─► live vehicle: post-event state
```

## Delivered

| PRD task | Result |
|---|---|
| Scenario configuration | `CrashConfig` (PRD §13.5): type, speed, striking-vehicle speed, direction, severity, location, pre/post duration, manoeuvre, occupancy, belts, seed. Cross-field validation returns 422 with readable messages |
| Simulation state machine | idle → configuring → ready → running → event_detected → post_event → replay → completed (plus failed). Shown as a stepper and streamed as `crash_status` |
| Crash event generation | `app/crash/generator.py`: 100 Hz kinematic model with a haversine pulse (A = 2Δv/T), a side slide plus yaw, a tripped rollover with ground contacts every 90°, and motion to rest |
| Sensor event profile | All 20 sensors are derived from one state: acceleration, gyros, speeds, brake, steering, battery dip and stall, gravity components when rolled, GPS, occupancy and belts |
| Damage generation | `app/crash/assess.py`: zone weight × location modifier × measured intensity (Δv, or roll angle), giving none/minor/moderate/severe with zone, confidence and explanation |
| Incident generation | Incident record (PRD §5.8/§11.7) plus a timeline (§11.8), occupants (§11.9) and a replay dataset (§14.1), saved to SQLite |

Also delivered:

- **Event engine** (`app/crash/events.py`): detects the impact (more than 4 g for 2 samples) or the rollover (more than 100 °/s for
  0.1 s) from the signals, then measures Δv (integrated pulse), peak g, pulse duration, maximum roll and time to rest.
- **Post-event vehicle state:**
  - The live simulation pauses and the mode becomes `collision`, then `post_event`.
  - Damaged components lose health (minor −15, moderate −35, severe −60).
  - The twin's Damage overlay, the top-bar incident badge and the overview's recent-incident card all show the incident.
  - Resetting the live simulation clears the post-event state. The incident stays stored.
- **Passenger assessment:** a dynamics score from Δv or roll, near or far side, and belt state. Wording follows PRD §5.10,
  and a test scans every scenario for forbidden medical claims.
- **Crash Simulator page:** configuration form, state stepper, post-event banner with vehicle reset, and the incident
  result: metrics, pulse chart, damage list, passenger seat map and timeline.
- **Incident API:** list (paged, `X-Total-Count`), detail, timeline, damage, occupants, replay, windowed signals, and a
  status update.

Model parameters (pulse shapes, severity factors, damage weights, occupant thresholds, health penalties) are in
`app/data/crash_model_v1.json`.

## Test results

- Backend `pytest`: **156 passed** (44 new). Highlights:
  - **Physics consistency:** measured Δv matches the model for 3 severities, the peak matches 2Δv/T, braking lowers the
    impact speed, the side-impact sign and rotation are right, the rear-impact push is right, and rollovers reach
    90°/180°/360° and settle with the matching gravity on Z.
  - **Damage:** follows the impact zone, stays on the struck side only, shifts with offset, scales with severity, and a
    rollover damages the roof.
  - **Occupants:** states, near versus far side, unknown belt → uncertain, and **no forbidden medical wording** across 8
    scenario/severity combinations.
  - **API flow:** create → start → completed → incident stored → post-event mode (live start 409, health penalised) →
    reset clears it.
  - **Reproducibility:** a rerun gives identical metrics and damage; list ordering and paging work; replay sub-resources
    are complete; persistence survives a new store instance.
  - **Edge cases:** a sub-threshold bump ends in `failed` with an explanation; the WebSocket state sequence is correct.
- `ruff`, `tsc` and `eslint` clean.
- Browser run (PRD §22.4 steps 11–16) with real wall-time playback:
  - A high-severity front impact at 60 km/h passed through Running → Event detected → Post-event → Completed.
  - INC-0001 was created: Δv 66.0 km/h, 46.7 g over 70 ms, 11 damaged components (bumper, hood and engine severe), and
    both occupants "Potentially high-risk crash dynamics. Assistance recommended."
  - The top bar showed Degraded and INCIDENT INC-0001. On the twin the hood was red and the front bumper read 38 against
    98 (−60).
  - "Reset vehicle" returned the vehicle to normal (bumper 98, badge gone) and kept the incident.

## Known issues / limitations

- The crash model is a plausibility model (pulse shapes, fixed mass ratios, zone weights). It is not FE crash physics,
  structural analysis or injury criteria. This is labelled everywhere.
- A low-severity bump below 4 g is not detected and ends in `failed`. That matches threshold-based sensing.
- The incident analysis page, replay player, history table, export and record deletion come in Milestone 6. The data and
  endpoints exist now.
- Crash simulation objects live in memory (incidents are persisted). One crash at a time per vehicle.
- Still open: Playwright UI tests, auth, and the real 3D model.

## Next: Milestone 6 (Incident Analysis)

Incident detail page, synchronised replay (twin pose plus sensor graphs on one event clock), event-marker navigation,
the damage overlay in replay, the passenger panel, the incident history table (search, filter, sort, paging, export,
delete simulated records).
