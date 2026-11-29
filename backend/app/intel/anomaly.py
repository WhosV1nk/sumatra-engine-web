"""Deterministic rule-based anomaly detection (PRD §5.5, Milestone 3).

Each rule turns the current tick into zero or more *conditions*, each keyed by
(rule, subject). A tracker per key applies the lifecycle:

    condition holds >= min_duration      -> anomaly opened, status "new"
    still holding after promote_after    -> "active"
    condition absent for clear_after     -> "resolved" (or stays "dismissed")

Rules are pure functions of the sample, the validated qualities and the config,
so detection is reproducible and testable without the website.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any

from ..schemas import Anomaly, AnomalyEvidence, AnomalyStatus, Severity
from .validation import Quality

SEVERITY_ORDER = {Severity.low: 0, Severity.medium: 1, Severity.high: 2}

RECOMMENDATIONS = {
    "sensor.engine_temp": "Inspect cooling system (coolant level, fan, thermostat).",
    "sensor.battery_voltage": "Check charging system and battery condition.",
    "sensor.battery_temp": "Inspect battery and its thermal environment.",
    "sensor.vehicle_speed": "Review driving data; speed outside configured operating range.",
}


@dataclass
class Condition:
    """One rule firing on one subject in the current tick."""

    key: str
    type: str
    component_id: str
    sensor_ids: list[str]
    severity: Severity
    strength: float  # 0..1 detection strength
    observed: float | str | None
    threshold: float | str | None
    description: str
    recommendation: str
    rule: str
    min_duration: float
    clear_after: float | None = None


@dataclass
class _Tracker:
    first_true: float | None = None
    last_true: float | None = None
    anomaly: Anomaly | None = None
    peak_strength: float = 0.0


@dataclass
class RuleContext:
    t: float
    values: dict[str, Any]
    quality: dict[str, Quality]
    sensors: dict[str, Any]  # sensor_id -> Sensor (registry)
    validation: dict[str, dict]
    rules: dict[str, Any]


def _primary_component(ctx: RuleContext, sid: str) -> str:
    return ctx.sensors[sid].component_ids[0]


def _sev_from_fraction(frac: float) -> Severity:
    return Severity.low if frac < 0.05 else Severity.medium if frac < 0.15 else Severity.high


# --- rules -------------------------------------------------------------------


def rule_quality(ctx: RuleContext) -> Iterable[Condition]:
    for sid, q in ctx.quality.items():
        if q == Quality.valid:
            continue
        s = ctx.sensors[sid]
        cfg = ctx.rules[q.value]
        if q == Quality.missing:
            yield Condition(
                key=f"missing:{sid}", type="signal_missing", component_id=_primary_component(ctx, sid),
                sensor_ids=[sid], severity=Severity.medium, strength=1.0, observed=None, threshold=None,
                description=f"{s.name} is not producing samples.",
                recommendation="Check the sensor connection and signal path.",
                rule="missing", min_duration=cfg["min_duration_s"],
            )
        else:
            raw = ctx.values.get(sid)
            yield Condition(
                key=f"invalid:{sid}", type="invalid_value", component_id=_primary_component(ctx, sid),
                sensor_ids=[sid], severity=Severity.medium, strength=1.0,
                observed=raw if isinstance(raw, (int, float)) else str(raw),
                threshold=str(ctx.validation.get(sid, {}).get("physical", "type")),
                description=f"{s.name} reported a value outside its physical range; samples are excluded from assessments.",
                recommendation="Check sensor calibration and wiring.",
                rule="invalid", min_duration=cfg["min_duration_s"],
            )


def rule_operating_range(ctx: RuleContext) -> Iterable[Condition]:
    cfg = ctx.rules["range"]
    for sid, spec in ctx.validation.items():
        if "operating" not in spec or ctx.quality.get(sid) != Quality.valid:
            continue
        v = float(ctx.values[sid])
        lo, hi = spec["operating"]
        if lo <= v <= hi:
            continue
        s = ctx.sensors[sid]
        span = hi - lo
        frac = (v - hi) / span if v > hi else (lo - v) / span
        side = "above operating max" if v > hi else "below operating min"
        limit = hi if v > hi else lo
        yield Condition(
            key=f"range:{sid}", type="range_exceeded", component_id=_primary_component(ctx, sid),
            sensor_ids=[sid], severity=_sev_from_fraction(frac), strength=min(1.0, 0.5 + 2 * frac),
            observed=round(v, 3), threshold=limit,
            description=f"{s.name} {v:.2f} {s.unit} {side} {limit} {s.unit}.",
            recommendation=RECOMMENDATIONS.get(sid, "Inspect the associated component."),
            rule="range", min_duration=cfg["min_duration_s"],
        )


def rule_hard_deceleration(ctx: RuleContext) -> Iterable[Condition]:
    cfg = ctx.rules["hard_deceleration"]
    sid = "sensor.accel.x"
    if ctx.quality.get(sid) != Quality.valid:
        return
    ax = float(ctx.values[sid])
    if ax >= cfg["threshold_ms2"]:
        return
    high = ax <= cfg["high_ms2"]
    yield Condition(
        key="hard_deceleration", type="hard_deceleration", component_id="structure.chassis",
        sensor_ids=[sid, "sensor.vehicle_speed", "sensor.brake_input"],
        severity=Severity.high if high else Severity.medium,
        strength=min(1.0, abs(ax) / abs(cfg["high_ms2"])), observed=round(ax, 3), threshold=cfg["threshold_ms2"],
        description=f"Sudden deceleration of {ax:.1f} m/s² (threshold {cfg['threshold_ms2']} m/s²).",
        recommendation="Review the event and check for collision indicators.",
        rule="hard_deceleration", min_duration=cfg["min_duration_s"], clear_after=cfg["clear_after_s"],
    )


def rule_vibration(ctx: RuleContext) -> Iterable[Condition]:
    cfg = ctx.rules["vibration"]
    vib, spd = "sensor.suspension_vibration", "sensor.vehicle_speed"
    if ctx.quality.get(vib) != Quality.valid or ctx.quality.get(spd) != Quality.valid:
        return
    expected = cfg["base_rms"] + cfg["per_kmh"] * float(ctx.values[spd])
    ratio = float(ctx.values[vib]) / expected
    if ratio <= cfg["ratio_threshold"]:
        return
    yield Condition(
        key="vibration:suspension", type="vibration_threshold", component_id="suspension.system",
        sensor_ids=[vib, spd],
        severity=Severity.high if ratio >= cfg["ratio_high"] else Severity.medium,
        strength=min(1.0, ratio / cfg["ratio_high"]), observed=round(ratio, 2), threshold=cfg["ratio_threshold"],
        description=f"Vibration {ratio:.1f}x the speed-normalised expectation (threshold {cfg['ratio_threshold']}x).",
        recommendation="Inspect dampers, bushings and mounts.",
        rule="vibration", min_duration=cfg["min_duration_s"],
    )


def rule_wheel_speed_consistency(ctx: RuleContext) -> Iterable[Condition]:
    cfg = ctx.rules["wheel_speed_consistency"]
    spd = "sensor.vehicle_speed"
    if ctx.quality.get(spd) != Quality.valid:
        return
    v = float(ctx.values[spd])
    if v < cfg["min_speed_kmh"]:
        return
    tol = max(cfg["abs_kmh"], cfg["rel"] * v)
    for corner in ("fl", "fr", "rl", "rr"):
        sid = f"sensor.wheel_speed.{corner}"
        if ctx.quality.get(sid) != Quality.valid:
            continue
        w = float(ctx.values[sid])
        diff = w - v
        if abs(diff) <= tol:
            continue
        s = ctx.sensors[sid]
        yield Condition(
            key=f"consistency:{sid}", type="signal_inconsistency", component_id=_primary_component(ctx, sid),
            sensor_ids=[sid, spd], severity=Severity.medium, strength=min(1.0, abs(diff) / (2 * tol)),
            observed=round(diff, 2), threshold=round(tol, 2),
            description=f"{s.name} differs from vehicle speed by {diff:+.1f} km/h (tolerance ±{tol:.1f}).",
            recommendation="Inspect the wheel-speed sensor and tone ring.",
            rule="wheel_speed_consistency", min_duration=cfg["min_duration_s"],
        )


RULES = [rule_quality, rule_operating_range, rule_hard_deceleration, rule_vibration, rule_wheel_speed_consistency]


# --- detector ----------------------------------------------------------------


@dataclass
class AnomalyDetector:
    sensors: dict[str, Any]
    validation: dict[str, dict]
    rules: dict[str, Any]
    anomalies: dict[str, Anomaly] = field(default_factory=dict)
    _trackers: dict[str, _Tracker] = field(default_factory=dict)
    _seq: int = 0

    def reset(self) -> None:
        self.anomalies.clear()
        self._trackers.clear()
        self._seq = 0

    @property
    def open(self) -> list[Anomaly]:
        return [a for a in self.anomalies.values() if a.status in (AnomalyStatus.new, AnomalyStatus.active)]

    def degraded_sensors(self) -> set[str]:
        """Sensors flagged by consistency rules (their readings are suspect)."""
        return {
            a.sensor_ids[0]
            for a in self.open
            if a.type == "signal_inconsistency"
        }

    def update(self, t: float, values: dict[str, Any], quality: dict[str, Quality]) -> list[Anomaly]:
        """Evaluate rules for one tick; return anomalies whose record changed."""
        ctx = RuleContext(t, values, quality, self.sensors, self.validation, self.rules)
        firing = {c.key: c for rule in RULES for c in rule(ctx)}
        changed: list[Anomaly] = []
        promote = self.rules["promote_active_after_s"]
        clear_default = self.rules["clear_after_s"]

        for key, cond in firing.items():
            tr = self._trackers.setdefault(key, _Tracker())
            if tr.first_true is None:
                tr.first_true = t
            tr.last_true = t
            a = tr.anomaly
            if a is None:
                if t - tr.first_true + 1e-9 >= cond.min_duration:
                    tr.anomaly = self._open(t, tr.first_true, cond)
                    changed.append(tr.anomaly)
                continue
            dirty = self._refresh(a, t, cond)
            if a.status == AnomalyStatus.new and t - a.t >= promote:
                a.status = AnomalyStatus.active
                dirty = True
            if dirty:
                changed.append(a)

        for key, tr in self._trackers.items():
            if key in firing:
                continue
            tr.first_true = None
            a = tr.anomaly
            if a is None or tr.last_true is None:
                continue
            clear_after = a.evidence.clear_after_s or clear_default
            if t - tr.last_true + 1e-9 >= clear_after:
                if a.status != AnomalyStatus.dismissed:
                    a.status = AnomalyStatus.resolved
                a.resolved_t = tr.last_true
                tr.anomaly = None
                changed.append(a)
        return changed

    def _open(self, t: float, onset: float, c: Condition) -> Anomaly:
        self._seq += 1
        a = Anomaly(
            anomaly_id=f"AN-{self._seq:04d}",
            t=round(t, 3),
            onset_t=round(onset, 3),
            component_id=c.component_id,
            sensor_ids=c.sensor_ids,
            type=c.type,
            severity=c.severity,
            confidence=round(c.strength, 2),
            description=c.description,
            recommendation=c.recommendation,
            evidence=AnomalyEvidence(
                rule=c.rule,
                threshold=c.threshold,
                observed=c.observed,
                peak=c.observed,
                window_start_t=round(onset, 3),
                window_end_t=round(t, 3),
                clear_after_s=c.clear_after,
            ),
            status=AnomalyStatus.new,
        )
        self.anomalies[a.anomaly_id] = a
        return a

    @staticmethod
    def _refresh(a: Anomaly, t: float, c: Condition) -> bool:
        """Track the latest observation; escalate severity/peak. Returns True if notable."""
        ev = a.evidence
        ev.observed = c.observed
        ev.window_end_t = round(t, 3)
        dirty = False
        if SEVERITY_ORDER[c.severity] > SEVERITY_ORDER[a.severity]:
            a.severity = c.severity
            a.description = c.description
            dirty = True
        if c.strength > a.confidence + 0.05:
            a.confidence = round(c.strength, 2)
            dirty = True
        if isinstance(c.observed, (int, float)) and isinstance(ev.peak, (int, float)):
            # "peak" = furthest from the threshold in the violating direction
            if isinstance(ev.threshold, (int, float)):
                worse = abs(c.observed - ev.threshold) > abs(ev.peak - ev.threshold)
            else:
                worse = abs(c.observed) > abs(ev.peak)
            if worse:
                ev.peak = c.observed
        return dirty

    def dismiss(self, anomaly_id: str) -> Anomaly:
        a = self.anomalies[anomaly_id]
        if a.status in (AnomalyStatus.new, AnomalyStatus.active):
            a.status = AnomalyStatus.dismissed
        return a
