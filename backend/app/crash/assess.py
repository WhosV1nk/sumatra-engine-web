"""Scenario-based damage and occupant assessments (PRD §13.7, §5.10).

Damage: severity_c = weight(scenario, component) x location modifier x intensity,
where intensity comes from the *measured* Δv (impacts) or roll angle (rollover).
These are estimates for demonstration, not structural calculations.

Occupants: a crash-dynamics score from Δv / roll, seat position relative to the
impact, and seat-belt state. The wording follows the PRD §5.10 safety
restrictions: never "injured", "safe", "unconscious" or "no emergency required";
only occupancy, risk-indicating dynamics, recommendations and uncertainty.
"""

from __future__ import annotations

import itertools

from ..schemas import (
    BeltState,
    CrashConfig,
    CrashScenarioType,
    CrashSeverity,
    DamageAssessment,
    DamageCategory,
    OccupancyState,
    OccupantAssessment,
    OccupantAssessmentState,
)
from .events import Detection
from .model import crash_model

DISCLAIMER = (
    "All values derive from a deterministic scenario model (crash_model_v1) on simulated data. "
    "Damage and occupant assessments are estimates with stated confidence, not structural or medical findings."
)


def _interp(points: dict[str, float], x: float) -> float:
    xs = sorted((float(k), v) for k, v in points.items())
    if x <= xs[0][0]:
        return xs[0][1] * x / xs[0][0]
    for (x0, y0), (x1, y1) in itertools.pairwise(xs):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return xs[-1][1]


def intensity(cfg: CrashConfig, d: Detection) -> float:
    m = crash_model()["damage_intensity"]
    if cfg.scenario_type == CrashScenarioType.rollover:
        return _interp(m["rollover_by_angle"], d.max_roll_deg)
    return min(1.2, d.delta_v_kmh / m["impact_full_scale_dv_kmh"])


def damage(cfg: CrashConfig, d: Detection, component_ids, zero_offset_ms: int = 0) -> list[DamageAssessment]:
    m = crash_model()
    kind = cfg.scenario_type
    raw = dict(m["damage_weights"][kind.value])
    if kind == CrashScenarioType.side_impact:
        near = cfg.impact_direction  # left | right
        raw[f"wheel.front_{near}"] = raw.pop("wheel.front_near")
        raw[f"wheel.rear_{near}"] = raw.pop("wheel.rear_near")
        loc_mod = m["location_modifiers"].get(f"side_{cfg.impact_location}", {})
        for k in ("wheel.front_near", "wheel.rear_near"):
            if k in loc_mod:
                raw[k.replace("near", near)] *= loc_mod[k]
        if "steering.system" in loc_mod:
            raw["steering.system"] *= loc_mod["steering.system"]
        if near == "right" and kind == CrashScenarioType.side_impact:
            raw["electrical.battery"] = 0.4 * (1.6 if cfg.impact_location == "front" else 0.5)
    elif cfg.impact_location in ("left_offset", "right_offset"):
        mod = m["location_modifiers"][cfg.impact_location]
        for cid, side in m["component_side"].items():
            if cid in raw:
                raw[cid] *= mod[side]

    inten = intensity(cfg, d)
    th = m["damage_thresholds"]
    label = kind.value.replace("_", " ")
    out = []
    for cid in component_ids:
        w = raw.get(cid, 0.0)
        sev = max(0.0, min(1.0, w * inten))
        if sev >= th["severe"]:
            cat = DamageCategory.severe
        elif sev >= th["moderate"]:
            cat = DamageCategory.moderate
        elif sev >= th["minor"]:
            cat = DamageCategory.minor
        else:
            cat = DamageCategory.none
        zone = "direct" if w >= 0.7 else "adjacent" if w >= 0.35 else "indirect" if w > 0 else "outside"
        conf = {"direct": 0.7, "adjacent": 0.6, "indirect": 0.45, "outside": 0.5}[zone]
        basis = (
            f"Δv {d.delta_v_kmh:.0f} km/h, peak {d.peak_g:.0f} g"
            if kind != CrashScenarioType.rollover
            else f"roll {d.max_roll_deg:.0f}°"
        )
        if zone == "outside":
            explanation = f"Outside the modelled impact zone for a {label}; no damage estimated."
        else:
            explanation = (
                f"{label.capitalize()} ({basis}): component is in the {zone} impact zone; "
                f"estimated {cat.value} (scenario-based estimate, not a structural calculation)."
            )
        out.append(
            DamageAssessment(
                component_id=cid,
                category=cat,
                severity=round(sev, 2),
                confidence=conf,
                zone=zone,
                scenario_source=f"{cfg.scenario_type.value}/{cfg.severity.value}/{cfg.impact_location}",
                timestamp_offset_ms=zero_offset_ms,
                explanation=explanation,
            )
        )
    return out


def occupants(cfg: CrashConfig, d: Detection, incident_id: str) -> list[OccupantAssessment]:
    m = crash_model()["occupant"]
    kind = cfg.scenario_type
    out = []
    for seat in ("driver", "front_passenger", "rear_left", "rear_right"):
        occupied = cfg.occupancy[seat]
        belt = cfg.seatbelts[seat]
        evidence = {
            "delta_v_kmh": round(d.delta_v_kmh, 1),
            "peak_accel_g": round(d.peak_g, 1),
            "max_roll_deg": round(d.max_roll_deg, 1),
            "seatbelt": belt.value,
        }
        if not occupied:
            out.append(
                OccupantAssessment(
                    incident_id=incident_id, seat_id=seat, occupancy=OccupancyState.unoccupied,
                    seatbelt=belt, assessment=OccupantAssessmentState.no_assessment,
                    message="Seat unoccupied; no assessment.", confidence=0.8, evidence=evidence,
                )
            )
            continue

        if kind == CrashScenarioType.rollover:
            score = d.max_roll_deg / m["rollover_full_scale_deg"]
        elif kind == CrashScenarioType.side_impact:
            near = m["seat_side"][seat] == cfg.impact_direction
            evidence["impact_side"] = "near" if near else "far"
            score = d.delta_v_kmh / m["side_full_scale_dv_kmh"] * (m["near_side_factor"] if near else m["far_side_factor"])
        else:
            score = d.delta_v_kmh / m["front_rear_full_scale_dv_kmh"]
        if belt == BeltState.unfastened:
            score *= m["unbelted_factor"]
        evidence["dynamics_score"] = round(score, 2)

        if score >= m["high_risk_score"]:
            state = OccupantAssessmentState.potentially_high_risk_event
            msg = "Occupancy detected. Potentially high-risk crash dynamics. Assistance recommended."
            conf = 0.65
        elif belt == BeltState.unknown:
            state = OccupantAssessmentState.uncertain
            msg = "Occupancy detected. Seat-belt state unknown; passenger status uncertain."
            conf = 0.45
        elif score >= m["further_assessment_score"]:
            state = OccupantAssessmentState.further_assessment_recommended
            msg = "Occupancy detected. Further assessment recommended."
            conf = 0.6
        else:
            state = OccupantAssessmentState.assessment_available
            msg = (
                "Occupancy detected. Crash dynamics below the configured high-risk thresholds; "
                "passenger status uncertain without further assessment."
            )
            conf = 0.55
        out.append(
            OccupantAssessment(
                incident_id=incident_id, seat_id=seat, occupancy=OccupancyState.occupied, seatbelt=belt,
                assessment=state, message=msg, confidence=conf, evidence=evidence,
            )
        )
    return out


def incident_severity(cfg: CrashConfig, d: Detection) -> CrashSeverity:
    th = crash_model()["incident_severity_dv_kmh"]
    if cfg.scenario_type == CrashScenarioType.rollover:
        return CrashSeverity.high if d.max_roll_deg >= 180 else CrashSeverity.medium
    if d.delta_v_kmh >= th["high"]:
        return CrashSeverity.high
    if d.delta_v_kmh >= th["medium"]:
        return CrashSeverity.medium
    return CrashSeverity.low
