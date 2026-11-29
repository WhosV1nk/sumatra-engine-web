"""Trend-based predictive maintenance prototype (PRD §5.6, Milestone 4).

For each configured degradation indicator:
  1. average raw samples into 1 s buckets (valid samples only)
  2. fit a robust linear trend (Theil–Sen: median of pairwise slopes) to the last
     `window_s` seconds; short rough-road patches barely move it
  3. forecast only if the trend is significant (t-stat), fits well (R²), points
     toward the limit in every third of the window (rejects steps such as rough
     road), and is not levelling off below the limit (plateau estimated from the
     three segment means: e.g. a warming-up engine approaching steady state)
  4. time-to-threshold from the fitted value at "now"; band from slope ± 2·SE
  5. risk from the ETA (high / medium / low) or `exceeded` when past the limit

Recommendations open while an indicator is medium/high/exceeded and close after
`close_after_s` without such risk. Everything is deterministic given the samples.

This is an illustrative prototype on simulated, time-compressed data. It is not
a validated remaining-useful-life model.
"""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime
from statistics import median
from typing import Any

from ..schemas import (
    Anomaly,
    ForecastPoint,
    IndicatorForecast,
    IndicatorTrend,
    MaintenanceEvidence,
    MaintenanceRecommendation,
    RecommendationStatus,
    RiskLevel,
    TrendFit,
    TrendPoint,
    TrendState,
)
from .validation import Quality

METHOD = "theil_sen_linear_v1"
DISCLAIMER = (
    "Illustrative trend-based forecasts from simulated, time-compressed data. "
    "Not validated maintenance predictions or remaining-useful-life estimates."
)
RISK_ORDER = {
    RiskLevel.none: 0,
    RiskLevel.low: 1,
    RiskLevel.medium: 2,
    RiskLevel.high: 3,
    RiskLevel.exceeded: 4,
}
HOT = {RiskLevel.medium, RiskLevel.high, RiskLevel.exceeded}


# --- robust fit ----------------------------------------------------------------


@dataclass(frozen=True)
class Fit:
    slope: float
    intercept: float
    r2: float
    t_stat: float
    se: float
    sigma: float
    n: int
    t0: float
    t1: float

    def at(self, t: float) -> float:
        return self.slope * t + self.intercept


def theil_sen(points: list[tuple[float, float]]) -> Fit | None:
    n = len(points)
    if n < 3:
        return None
    ts = [p[0] for p in points]
    vs = [p[1] for p in points]
    slopes = [
        (vs[j] - vs[i]) / (ts[j] - ts[i]) for i in range(n) for j in range(i + 1, n) if ts[j] != ts[i]
    ]
    if not slopes:
        return None
    m = median(slopes)
    b = median(v - m * t for t, v in points)
    resid = [v - (m * t + b) for t, v in points]
    mean_v = sum(vs) / n
    sst = sum((v - mean_v) ** 2 for v in vs)
    sse = sum(r * r for r in resid)
    r2 = max(0.0, 1 - sse / sst) if sst > 0 else 0.0
    med_r = median(resid)
    sigma = 1.4826 * median(abs(r - med_r) for r in resid)
    if sigma == 0:
        sigma = math.sqrt(sse / max(1, n - 2))
    mean_t = sum(ts) / n
    sxx = sum((t - mean_t) ** 2 for t in ts)
    se = sigma / math.sqrt(sxx) if sxx > 0 else math.inf
    t_stat = abs(m) / se if se > 0 else (math.inf if m else 0.0)
    return Fit(m, b, r2, t_stat, se, sigma, n, ts[0], ts[-1])


# --- indicators ----------------------------------------------------------------


@dataclass
class Indicator:
    spec: dict[str, Any]
    samples: deque[tuple[float, float]]
    bucket: int | None = None
    acc: float = 0.0
    count: int = 0

    @property
    def id(self) -> str:
        return self.spec["indicator_id"]

    @property
    def rising(self) -> bool:
        return self.spec["direction"] == "rising"


def _indicator_value(spec: dict, values: dict, quality: dict, rules: dict) -> float | None:
    sid = spec["sensor_id"]
    if quality.get(sid) != Quality.valid:
        return None
    kind = spec["kind"]
    if kind == "sensor":
        return float(values[sid])
    spd = "sensor.vehicle_speed"
    if quality.get(spd) != Quality.valid:
        return None
    v = float(values[spd])
    if kind == "vibration_ratio":
        cfg = rules["vibration"]
        return float(values[sid]) / (cfg["base_rms"] + cfg["per_kmh"] * v)
    if kind == "wheel_deviation":
        cfg = rules["wheel_speed_consistency"]
        if v < cfg["min_speed_kmh"]:
            return None
        return abs(float(values[sid]) - v) / max(cfg["abs_kmh"], cfg["rel"] * v)
    raise ValueError(f"unknown indicator kind {kind}")


def _fmt_eta(s: float) -> str:
    return f"{s:.0f} s" if s < 90 else f"{s / 60:.1f} min"


@dataclass
class Predictor:
    config: dict[str, Any]  # registry.predictive
    rules: dict[str, Any]  # registry.rules
    indicators: dict[str, Indicator] = field(default_factory=dict)
    recommendations: dict[str, MaintenanceRecommendation] = field(default_factory=dict)
    forecasts: dict[str, IndicatorForecast] = field(default_factory=dict)
    _open_by_indicator: dict[str, str] = field(default_factory=dict)
    _last_hot: dict[str, float] = field(default_factory=dict)
    _seq: int = 0
    now: float = 0.0

    def __post_init__(self) -> None:
        maxlen = int(self.config["history_s"] / self.config["sample_period_s"])
        self.indicators = {
            spec["indicator_id"]: Indicator(spec, deque(maxlen=maxlen)) for spec in self.config["indicators"]
        }
        self._refresh_forecasts()

    def reset(self) -> None:
        for ind in self.indicators.values():
            ind.samples.clear()
            ind.bucket, ind.acc, ind.count = None, 0.0, 0
        self.recommendations.clear()
        self._open_by_indicator.clear()
        self._last_hot.clear()
        self._seq = 0
        self.now = 0.0
        self._refresh_forecasts()

    # -- ingest ------------------------------------------------------------------

    def observe(self, t: float, values: dict, quality: dict) -> bool:
        """Feed one tick. Returns True when at least one 1 s sample closed."""
        period = self.config["sample_period_s"]
        bucket = math.floor((t - 1e-9) / period)
        closed = False
        for ind in self.indicators.values():
            if ind.bucket is not None and bucket > ind.bucket:
                if ind.count:
                    ind.samples.append((round((ind.bucket + 1) * period, 6), ind.acc / ind.count))
                ind.acc, ind.count = 0.0, 0
                closed = True
            ind.bucket = bucket
            v = _indicator_value(ind.spec, values, quality, self.rules)
            if v is not None and math.isfinite(v):
                ind.acc += v
                ind.count += 1
        if closed:
            self.now = round(bucket * period, 6)
        return closed

    # -- assessment --------------------------------------------------------------

    def _window(self, ind: Indicator) -> list[tuple[float, float]]:
        cutoff = self.now - self.config["window_s"]
        return [p for p in ind.samples if p[0] > cutoff]

    def trend(self, indicator_id: str) -> IndicatorTrend:
        ind = self.indicators[indicator_id]
        fit = theil_sen(self._window(ind))
        s = ind.spec
        return IndicatorTrend(
            indicator_id=ind.id,
            component_id=s["component_id"],
            name=s["name"],
            unit=s["unit"],
            limit=s["limit"],
            direction=s["direction"],
            sample_period_s=self.config["sample_period_s"],
            samples=[TrendPoint(t=t, v=round(v, 4)) for t, v in ind.samples],
            fit=self._fit_model(fit),
        )

    @staticmethod
    def _fit_model(fit: Fit | None) -> TrendFit | None:
        if fit is None:
            return None
        return TrendFit(
            method=METHOD,
            slope_per_s=round(fit.slope, 6),
            intercept=round(fit.intercept, 4),
            r2=round(fit.r2, 3),
            t_stat=round(min(fit.t_stat, 1e6), 2),
            n=fit.n,
            window_start_t=fit.t0,
            window_end_t=fit.t1,
        )

    def _assumptions(self) -> list[str]:
        c = self.config
        return [
            f"The linear trend of the last {c['window_s']} s continues unchanged.",
            "The threshold is the configured operating limit, not a failure point.",
            "Simulated time is compressed: real degradation develops over weeks or months.",
            "Robust Theil–Sen fit on 1 s averages of valid samples only.",
        ]

    def _assess(self, ind: Indicator) -> IndicatorForecast:
        c, s = self.config, ind.spec
        limit = float(s["limit"])
        pts = self._window(ind)
        current = pts[-1][1] if pts else None
        base = {
            "indicator_id": ind.id,
            "component_id": s["component_id"],
            "name": s["name"],
            "unit": s["unit"],
            "limit": limit,
            "direction": s["direction"],
            "current": round(current, 4) if current is not None else None,
            "assumptions": self._assumptions(),
        }

        def result(state, risk, fit=None, explanation="", confidence=0.0, eta=None, lo=None, hi=None, proj=()):
            return IndicatorForecast(
                **base,
                state=state,
                risk=risk,
                fit=self._fit_model(fit),
                eta_s=eta,
                eta_low_s=lo,
                eta_high_s=hi,
                crossing_t=round(self.now + eta, 1) if eta is not None else None,
                confidence=round(confidence, 2),
                projection=list(proj),
                explanation=explanation,
            )

        if current is not None and (current > limit if ind.rising else current < limit):
            return result(
                TrendState.exceeded,
                RiskLevel.exceeded,
                theil_sen(pts),
                f"{s['name']} is beyond its {limit:g} {s['unit']} limit.",
                confidence=0.9,
                eta=0.0,
            )
        if len(pts) < c["min_samples"]:
            return result(
                TrendState.insufficient_data,
                RiskLevel.none,
                explanation=f"Collecting data ({len(pts)}/{c['min_samples']} samples).",
            )

        fit = theil_sen(pts)
        assert fit is not None
        floor = s.get("forecast_from")
        if floor is not None and (current < floor if ind.rising else current > floor):
            # domain gate, e.g. a cold engine's warm-up is not a degradation trend
            return result(
                TrendState.stable,
                RiskLevel.low,
                fit,
                s.get("forecast_from_note", f"Forecasting starts at {floor:g} {s['unit']}."),
                confidence=0.4,
            )
        toward = fit.slope > 0 if ind.rising else fit.slope < 0
        coverage = min(1.0, len(pts) / (c["window_s"] / c["sample_period_s"]))
        if not toward or fit.r2 < c["min_r2"] or fit.t_stat < c["min_t_stat"]:
            return result(
                TrendState.stable,
                RiskLevel.low,
                fit,
                "No significant trend toward the limit.",
                confidence=0.6 * coverage,
            )

        # Consistency: a real degradation ramp points toward the limit in every third
        # of the window. A step (e.g. a stretch of rough road) or noise fails this.
        third = len(pts) // 3
        segs = [theil_sen(pts[i * third : (i + 1) * third if i < 2 else len(pts)]) for i in range(3)]
        seg_slopes = [g.slope if g else 0.0 for g in segs]
        floor_ = c["segment_min_fraction"] * fit.slope
        consistent = all((sl >= floor_) if ind.rising else (sl <= floor_) for sl in seg_slopes)
        if not consistent:
            return result(
                TrendState.stable,
                RiskLevel.low,
                fit,
                "No consistent trend toward the limit across the window (step or noise, not a ramp).",
                confidence=0.6 * coverage,
            )
        # Saturation: for an exponential approach the segment means satisfy
        # r = (m3 - m2) / (m2 - m1) = exp(-Δ/τ) and the plateau is m3 + (m3 - m2)·r/(1 - r).
        # A linear ramp has r ≈ 1 (plateau -> ∞). If the plateau stays short of the
        # limit (e.g. a warming-up engine), no crossing is projected.
        seg_pts = [pts[i * third : (i + 1) * third] for i in range(3)]
        m1, m2, m3 = (sum(v for _, v in sp) / len(sp) for sp in seg_pts)
        d1, d2 = m2 - m1, m3 - m2
        if d1 != 0 and 0 < d2 / d1 < 1:
            r = d2 / d1
            plateau = m3 + d2 * r / (1 - r)
            if (plateau < limit) if ind.rising else (plateau > limit):
                return result(
                    TrendState.levelling_off,
                    RiskLevel.low,
                    fit,
                    f"Levelling off toward ~{plateau:.3g} {s['unit']}, short of the {limit:g} {s['unit']} limit; "
                    "no crossing projected.",
                    confidence=0.5 * coverage,
                )

        now_v = fit.at(self.now)
        gap = limit - now_v
        eta = max(0.0, gap / fit.slope)
        steep = fit.slope + (2 * fit.se if ind.rising else -2 * fit.se)
        shallow = fit.slope - (2 * fit.se if ind.rising else -2 * fit.se)
        lo = max(0.0, gap / steep) if steep != 0 else None
        hi = max(0.0, gap / shallow) if (shallow > 0 if ind.rising else shallow < 0) else None
        horizon = c["horizon_s"]

        if eta <= c["risk_high_s"]:
            risk = RiskLevel.high
        elif eta <= c["risk_medium_s"]:
            risk = RiskLevel.medium
        else:
            risk = RiskLevel.low
        confidence = min(0.95, fit.r2 * coverage * min(1.0, fit.t_stat / (2 * c["min_t_stat"])))

        span = min(horizon, max(60.0, eta * 1.25))
        steps = 24
        proj = []
        for k in range(steps + 1):
            dt = span * k / steps
            v = now_v + fit.slope * dt
            spread = 2 * fit.sigma + 2 * fit.se * dt
            proj.append(ForecastPoint(t=round(self.now + dt, 2), v=round(v, 4), lo=round(v - spread, 4), hi=round(v + spread, 4)))

        rate = fit.slope * 60
        if eta > horizon:
            explanation = (
                f"Trending {rate:+.3g} {s['unit']}/min; projected crossing is beyond the {horizon / 60:.0f} min horizon."
            )
            return result(TrendState.trending, RiskLevel.low, fit, explanation, confidence, None, lo, hi, proj)
        explanation = (
            f"Trending {rate:+.3g} {s['unit']}/min; projected to reach {limit:g} {s['unit']} "
            f"in ~{_fmt_eta(eta)} (simulated time)."
        )
        return result(
            TrendState.trending,
            risk,
            fit,
            explanation,
            confidence,
            round(eta, 1),
            round(lo, 1) if lo is not None else None,
            round(hi, 1) if hi is not None else None,
            proj,
        )

    def _refresh_forecasts(self) -> None:
        self.forecasts = {i: self._assess(ind) for i, ind in self.indicators.items()}

    # -- recommendations -----------------------------------------------------------

    def update(self, open_anomalies: list[Anomaly], wall_now: datetime) -> bool:
        """Recompute forecasts and recommendations. Returns True if recommendations changed."""
        self._refresh_forecasts()
        changed = False
        for iid, fc in self.forecasts.items():
            rec_id = self._open_by_indicator.get(iid)
            if fc.risk in HOT:
                self._last_hot[iid] = self.now
                evidence = MaintenanceEvidence(
                    indicator_id=iid,
                    current=fc.current,
                    limit=fc.limit,
                    slope_per_min=round(fc.fit.slope_per_s * 60, 4) if fc.fit else None,
                    eta_s=fc.eta_s,
                    eta_low_s=fc.eta_low_s,
                    eta_high_s=fc.eta_high_s,
                    r2=fc.fit.r2 if fc.fit else None,
                    anomaly_ids=[a.anomaly_id for a in open_anomalies if a.component_id == fc.component_id],
                )
                spec = self.indicators[iid].spec
                if rec_id is None:
                    self._seq += 1
                    rec = MaintenanceRecommendation(
                        recommendation_id=f"MR-{self._seq:04d}",
                        component_id=fc.component_id,
                        indicator_id=iid,
                        reason=fc.explanation,
                        evidence=evidence,
                        risk=fc.risk,
                        action=spec["action"],
                        confidence=fc.confidence,
                        status=RecommendationStatus.open,
                        generated_t=self.now,
                        updated_t=self.now,
                        generated_at=wall_now,
                        assumptions=fc.assumptions,
                    )
                    self.recommendations[rec.recommendation_id] = rec
                    self._open_by_indicator[iid] = rec.recommendation_id
                    changed = True
                else:
                    rec = self.recommendations[rec_id]
                    notable = (
                        rec.risk != fc.risk
                        or rec.evidence.anomaly_ids != evidence.anomaly_ids
                        or (rec.evidence.eta_s is None) != (evidence.eta_s is None)
                        or (
                            rec.evidence.eta_s is not None
                            and evidence.eta_s is not None
                            and abs(rec.evidence.eta_s - evidence.eta_s) >= 5
                        )
                    )
                    rec.reason, rec.evidence, rec.risk = fc.explanation, evidence, fc.risk
                    rec.confidence, rec.updated_t = fc.confidence, self.now
                    changed |= notable
            elif rec_id is not None and self.now - self._last_hot.get(iid, self.now) >= self.config["close_after_s"]:
                rec = self.recommendations[rec_id]
                rec.status = RecommendationStatus.closed
                rec.closed_t = self.now
                del self._open_by_indicator[iid]
                changed = True
        return changed

    def component_risks(self, component_ids) -> dict[str, RiskLevel]:
        risks = {cid: RiskLevel.none for cid in component_ids}
        for fc in self.forecasts.values():
            if RISK_ORDER[fc.risk] > RISK_ORDER[risks[fc.component_id]]:
                risks[fc.component_id] = fc.risk
        return risks

    def recommendations_sorted(self) -> list[MaintenanceRecommendation]:
        return sorted(
            self.recommendations.values(),
            key=lambda r: (r.status != RecommendationStatus.open, -RISK_ORDER[r.risk], -r.updated_t),
        )
