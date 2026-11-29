# Milestone 4 — Predictive Maintenance

**Date:** 2026-11-29 · **Status:** complete

**Deliverable (PRD §20):** health trends and forecasts. **Met.**

## Delivered

| PRD task | Result |
|---|---|
| Health history storage | Component health recorded every simulated second (600 s retained). `GET /components/{id}/health/history`. Shown as a step chart on the page and a sparkline in the twin panel |
| Trend generation | `app/intel/predict.py`: 1 s averages of valid samples per indicator; a robust Theil–Sen fit over the last 60 s. `GET /components/{id}/trend` |
| Forecast prototype | Time-to-threshold from the fitted value "now", with a band from slope ± 2·SE and a projected path with an uncertainty band. `GET /components/{id}/forecast` |
| Recommendation logic | One recommendation per indicator: opened while risk is medium, high or exceeded, updated live, closed after 30 s without risk. Uses the PRD §5.6 format: component, reason, evidence, risk, action, confidence, date. `GET /vehicles/{id}/maintenance` and a `maintenance_update` WebSocket event |
| Confidence display | Confidence is shown per forecast and per recommendation, alongside the fit R², sample count, ETA range and an assumptions list |

UI: the Predictive Maintenance page (component risk list, forecast chart per indicator, health history,
recommendations), the twin's "Predictive risk" overlay, the risk badge and open recommendations in the component
panel, and the overview maintenance card.

### Indicators (config: `vehicle_config_v1.json → predictive`)

| Indicator | Component | Limit | Notes |
|---|---|---|---|
| Engine temperature | Engine | 105 °C, rising | Forecasting starts at 80 °C. Below that the engine is warming up, which is not degradation |
| Battery voltage | Battery | 12.4 V, falling | |
| Battery temperature | Battery | 45 °C, rising | |
| Vibration ratio (speed-normalised) | Suspension | 2.5×, rising | Same normalisation as the M3 vibration rule |

Wheels, body panels, cabin and chassis have no degradation model in V1, so their risk shows "No forecast".

### Forecast gating (why there are no false alarms)

A crossing is projected only if **all** of these hold:

1. there are at least 45 samples in the window;
2. the trend is significant (t ≥ 4) and fits well (R² ≥ 0.6);
3. the trend points toward the limit in **every third** of the window, which rejects steps such as stretches of rough
   road;
4. the plateau estimated from the three segment means is beyond the limit, which rejects exponential approaches such
   as warm-up.

Risk: ETA ≤ 60 s → high, ≤ 300 s → medium, otherwise low. Past the limit → exceeded.

Each gate was added because a probe found a real false positive: engine warm-up (twice), a rough-road step, and
turn-driven wheel deviation, which led to removing the wheel indicators.

### Fault ramps slowed (simulator)

So that forecasts can lead detections, degradation faults now develop over minutes: overheating 0.1 °C/s, charging
fault 0.01 V/s, suspension wear 1 %/s. The M3 tests were adjusted to match.

## Test results

- Backend `pytest`: **112 passed** (19 new):
  - Theil–Sen exactness and outlier resistance;
  - gating cases (insufficient data, stable, linear ramp ETA, high and exceeded, falling, step, plateau, warm-up
    floor);
  - recommendation open, update and close;
  - **no maintenance risk in 10 simulated minutes × 4 seeds of normal driving**;
  - **overheating and charging faults forecast ≥ 60 s before the anomaly fires**;
  - API endpoints and the WebSocket event.
- Probe results (7 seeds): zero false forecasts. Lead time before the anomaly: about 160 s for overheating, about 140 s
  for the charging fault, and up to about 50 s for suspension wear. Wear on a rough patch can make the anomaly fire
  first, which is legitimate.
- `ruff`, `tsc` and `eslint` clean.
- Browser run (PRD §22.4 step 10) at 10×:
  - Cooling failure injected at t=164 s. At t=202 s the engine read 86.6 °C, the forecast was "trending +8.95 °C/min,
    reaching 105 °C in ~2.1 min", the risk was medium, and MR-0001 was open, while engine health was still 94 with no
    anomaly.
  - In an earlier run, the limit was actually crossed shortly after the forecast, and the anomaly then appeared.
  - The twin risk overlay and the panel history sparkline worked.

## Known issues / limitations

- Linear extrapolation over 60 s of compressed simulated time is a demonstration method, not remaining-useful-life
  modelling. This is labelled everywhere.
- The forecast band treats the fit as exact apart from noise. It does not model regime changes.
- History, forecasts and recommendations are in memory and cleared on reset or restart (persistence comes with M5).
- Still open: Playwright UI tests, auth, and the real 3D model.

## Next: Milestone 5 (Crash Simulator)

Scenario configuration, the simulation state machine, a deterministic collision generator (pulse, Δv, rotation),
damage and occupant assessments, incident records with persistence.
