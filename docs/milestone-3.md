# Milestone 3 — Intelligence Engine V0.1

**Date:** 2026-11-29 · **Status:** complete

**Deliverable (PRD §20):** a working assessment pipeline. **Met.**

```
simulator ─► signal validation ─► history ─► anomaly rules ─► health assessment ─► REST / WebSocket ─► twin, diagnostics, overview
   ▲ fault injection (simulated)
```

## Delivered

| PRD task | Result |
|---|---|
| Health assessment schema | `HealthAssessment` gains `baseline_value`, `data_quality`, `anomaly_ids` and `recommendation`. `confidence` is now always set |
| Signal validation | `app/intel/validation.py`: each sample is `valid`, `missing` or `invalid` (wrong type, NaN/inf, outside physical range). Limits are in `vehicle_config_v1.json → validation` |
| Rule-based anomaly detection | `app/intel/anomaly.py`: operating range, missing signal, invalid value, hard deceleration, speed-normalised vibration, wheel-speed consistency. Thresholds are in `vehicle_config_v1.json → anomaly_rules` |
| Health calculation | `app/intel/health.py`: H = baseline − Σ severity penalty (low 8 / medium 20 / high 40). Vehicle index = weighted sum. Confidence = 0.5 + 0.4 × the share of the component's sensors that are valid |
| Component state updates | Health is recalculated after every simulation batch and pushed as `health_update`. Sensor status becomes `invalid`, `offline` or `degraded` when the data says so |
| Anomaly visualisation | Twin "Anomaly" overlay (worst open severity per component). The live health overlay, overview card, component panel list and Sensors timeline markers all show anomalies |
| Evidence panel | Health & Diagnostics page with anomaly detail: rule, threshold, latest/peak value, window, detection strength, a chart of the evidence window with the threshold line, and links to the signal and to the twin |
| Simulated anomalies (PRD §13.2 Anomaly mode) | 7 injectable faults. Output faults don't change the driving sequence; the emergency stop does change dynamics. A fault log is kept for reproduction |

### Anomaly lifecycle

`new` once the condition holds for the rule's `min_duration`, then `active` if it is still holding 3 s later. It becomes
`resolved` once the condition has been absent for `clear_after` (5 s by default, 2 s for hard deceleration).
`dismissed` is a demonstration action: it keeps the record and removes the health penalty. A later occurrence opens a new
anomaly.

### Evidence chain (PRD §17)

Twin component → panel assessment (baseline, penalty, confidence) → anomaly list → anomaly detail (rule, threshold,
chart) → "View at t" → Sensors page centred on the onset, with the event marker on the timeline.

## Test results

- Backend `pytest`: **93 passed** (48 new):
  - validation cases;
  - every rule, plus the lifecycle and dismissal;
  - health penalties and confidence;
  - fault determinism, and every fault detected end-to-end;
  - a false-positive guard: 10 simulated minutes × 5 seeds of normal driving raise **zero** anomalies;
  - API and WebSocket integration.
- `ruff` clean, `tsc` clean, `eslint` clean.
- Manual browser run (PRD §22.4 steps 1–9) at 5×:
  - Suspension wear → AN-0001 (vibration, high, active). Suspension 82 → 42 (Critical), vehicle index 90.2 → 86.2,
    and the top bar shows Attention.
  - Engine overheating → AN-0002 (range exceeded, 119.2 °C vs 105 °C). Engine 94 → 74. The evidence chart shows the
    threshold and window.
  - "View at t" opened Sensors centred on t 01:28.1 with an event line, and the timeline showed 2 markers.
  - Twin anomaly overlay: suspension red. The Engine panel shows baseline 94 (−20), confidence 90% and the anomaly.
  - Clearing both faults resolved both anomalies (t 377.5), and the index returned to 90.2 (Normal).

## Known issues / limitations

- Thresholds are illustrative and the rules are simple. The vibration rule's speed normalisation is tuned to the
  simulator's model.
- Confidence measures data coverage, not model accuracy. This is labelled in the UI.
- Anomalies and history are in memory and cleared on reset or restart (persistence comes with incidents in M5).
- Health history and trends are not stored yet (Milestone 4).
- Still no UI automation (Playwright), no auth (PRD §16), and placeholder 3D geometry.
- Dev note: after large store changes, Next's dev server can keep a stale server module (we saw a 500 on `/health`).
  Restart `npm run dev` if that happens.

## Next: Milestone 4 (Predictive Maintenance)

Health history storage, degradation trends (for example the suspension-wear ramp), a forecast prototype with confidence
bands, and recommendation records with assumptions, all labelled as illustrative.
