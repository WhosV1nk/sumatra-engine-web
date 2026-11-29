"""Transparent prototype health assessment (PRD §5.4, Milestone 3).

    H_i = clamp(baseline_i - Σ penalty(severity of open anomalies on i), 0, 100)
    H_vehicle = Σ w_i H_i / Σ w_i

baseline_i is the configured starting condition of the component (seed values
in vehicle_config_v1.json). Penalties come from the anomaly detector, so health
moves only when there is evidence. Dismissed anomalies carry no penalty.

Confidence reflects data coverage, not model accuracy:
    0.5 + 0.4 x (share of the component's sensors with a valid latest sample)
Components without sensors stay at 0.5 (baseline only).
"""

from __future__ import annotations

from datetime import datetime

from ..registry import Registry, status_for, weighted_health
from ..schemas import Anomaly, DataSource, HealthAssessment, Severity, VehicleHealth
from .validation import Quality

METHOD = "rule_based_v1"
DISCLAIMER = (
    "Prototype index: configured baseline condition minus penalties for detected anomalies, "
    "computed from simulated data. Not a certified roadworthiness assessment."
)


def assess(
    reg: Registry,
    anomalies: list[Anomaly],
    quality: dict[str, Quality],
    penalties: dict[str, float],
    now: datetime,
    damage: dict[str, str] | None = None,
    damage_penalties: dict[str, float] | None = None,
) -> VehicleHealth:
    by_component: dict[str, list[Anomaly]] = {}
    for a in anomalies:
        by_component.setdefault(a.component_id, []).append(a)

    order = {Severity.low: 0, Severity.medium: 1, Severity.high: 2}
    components: list[HealthAssessment] = []
    values: dict[str, float] = {}
    for cid, comp in reg.components.items():
        base = reg.baseline.get(cid)
        own = by_component.get(cid, [])
        dmg = (damage or {}).get(cid)
        dmg_pen = (damage_penalties or {}).get(dmg, 0) if dmg else 0
        value = (
            None
            if base is None
            else max(0.0, min(100.0, base - sum(penalties[a.severity] for a in own) - dmg_pen))
        )
        if value is not None:
            values[cid] = value

        sensors = comp.sensor_ids
        valid = sum(quality.get(sid) == Quality.valid for sid in sensors)
        if not sensors:
            coverage, data_quality = None, "no_sensors"
        else:
            coverage = valid / len(sensors)
            data_quality = "good" if coverage == 1 else "none" if coverage == 0 else "partial"
        confidence = 0.5 if coverage is None else round(0.5 + 0.4 * coverage, 2)
        worst = max(own, key=lambda a: order[a.severity], default=None)

        components.append(
            HealthAssessment(
                component_id=cid,
                timestamp=now,
                health_value=round(value, 1) if value is not None else 0,
                baseline_value=base,
                status=status_for(value),
                confidence=confidence,
                method=METHOD,
                source=DataSource.simulation,
                data_quality=data_quality,
                supporting_sensor_ids=sensors,
                anomaly_ids=[a.anomaly_id for a in own],
                damage=dmg if dmg and dmg != "none" else None,
                recommendation=(
                    worst.recommendation
                    if worst
                    else f"Inspect for collision damage (estimated {dmg})."
                    if dmg in ("minor", "moderate", "severe")
                    else None
                ),
            )
        )

    index = round(weighted_health(values, reg.weights), 1)
    return VehicleHealth(
        vehicle_id=reg.vehicle.vehicle_id,
        timestamp=now,
        health_index=index,
        status=status_for(index),
        method=f"weighted_sum/{METHOD}",
        disclaimer=DISCLAIMER,
        source=DataSource.simulation,
        components=components,
    )
