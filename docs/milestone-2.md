# Milestone 2 — Sensor Simulation

**Date:** 2026-11-29 · **Status:** complete

**Deliverable (PRD §20):** a simulated sensor system. **Met.**

## Delivered

| PRD task | Result |
|---|---|
| Sensor schema | `SensorReading`, `SensorHistory`, `SensorState`, `SimulationInfo` in `schemas.py`, mirrored in `types.ts` |
| Sensor registry | Unchanged config. Status is now live: `offline` until the simulator produces a value, then `simulated` |
| Sensor generator | `app/sim/engine.py`: deterministic, seeded, 10 Hz, all 20 sensors derived from one vehicle-dynamics state |
| Sensor update mechanism | `app/sim/live.py` runs in the background. REST for state and history, WebSocket stream (see `api-contract.md`) |
| Sensor graph UI | Sensors page in the PRD §5.3 layout: status strip and controls on top, categorised list with live values and sparklines on the left, Recharts history (30/60/120 s) in the centre, details on the right, timeline at the bottom |
| Sensor filtering | Text filter plus a component filter (shares the twin's selected component) |
| Pause and reset | Start/Resume, Pause and Reset; speed 0.5–10×; seed editable at t=0 |
| Sensor-to-component mapping | Twin "Sensor status" overlay (worst status per component). The component panel shows live sensor evidence that links to the sensor's history |

## Simulator model (PRD §13.3)

A phase machine (idle, accelerate, cruise, brake, turn, plus occasional rough-road patches) sets the target speed and
steering. Longitudinal motion is limited by acceleration and jerk, with a 4 m/s² cap on normal braking. Steering is
rate-limited and yaw comes from a kinematic bicycle model. Every signal is derived from that state:

- the average wheel speed matches vehicle speed; in turns, the inside wheels run slower
- yaw rate has the same sign as steering; lateral acceleration = v·r
- brake input appears only while decelerating; pitch and roll rates follow acceleration
- vertical acceleration and suspension vibration grow with speed and road roughness
- engine temperature warms with load (first-order); battery voltage and temperature follow load and time
- GPS is integrated from heading and speed; occupancy and seat belts come from the configuration

Same seed + configuration ⇒ identical samples (tested). It is a plausibility model, not a validated vehicle model.

## Test results

- Backend `pytest`: **45 passed** (14 simulator unit tests, 12 simulation API/WebSocket integration tests, 19
  existing). `ruff` clean.
- Frontend `tsc --noEmit` and `eslint` clean.
- Manual browser run (1440×900):
  - The stream connects. Start → 20/20 sensors reporting, live values and sparklines, chart filling.
  - 5× speed and Pause work. While paused, hovering the chart shows the reading at that timestamp
    (t 00:34.1 → 60.34 km/h).
  - Braking shows up in Brake Input while Steering Input is turning.
  - Twin: the Sensor status overlay colours mapped parts Simulated. Battery's panel streams voltage and temperature.
  - After an API restart the client reconnects by itself. It shows Idle, the sensors turn grey (Offline) and values
    clear.

## Known issues / limitations

- Every sensor is emitted at the 10 Hz tick. Nominal rates (up to 200 Hz) are shown but not simulated.
- No anomaly injection yet. The PRD's optional anomalies arrive with the Milestone 3 detection rules.
- The WebSocket is unauthenticated, and the controls are open to anyone who can reach the API (PRD §16 is still planned).
- There is a single live simulation per backend process. It is in-memory, so a restart loses history.
- There are still no automated UI tests. Playwright is still to do.
- The client buffers 120 s for charts. The backend keeps 600 s per sensor.
- The `.claude/launch.json` preview entries still resolve to the old session folder. Run the servers with the
  README commands for now.

## Next: Milestone 3 (Intelligence Engine V0.1)

Signal validation, rule-based anomaly detection (with simulator-side anomaly injection), health from signals
instead of seeds, anomaly visualisation, and evidence links.
