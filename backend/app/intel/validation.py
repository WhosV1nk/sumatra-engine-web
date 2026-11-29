"""Signal validation (PRD §5.5, Milestone 3).

Classifies every sample before it reaches assessment logic:
- missing: the sensor produced no sample this tick
- invalid: wrong type, NaN/inf, or outside the sensor's physical range
- valid:   otherwise (it may still be outside its *operating* range; that is an
           anomaly about the vehicle, not a fault in the sensor)
"""

from __future__ import annotations

import math
from enum import StrEnum
from typing import Any


class Quality(StrEnum):
    valid = "valid"
    missing = "missing"
    invalid = "invalid"


def validate(value: Any, spec: dict[str, Any] | None) -> Quality:
    if value is None:
        return Quality.missing
    spec = spec or {}
    if spec.get("type") == "object":
        return Quality.valid if isinstance(value, dict) else Quality.invalid
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return Quality.invalid
    if not math.isfinite(value):
        return Quality.invalid
    lo, hi = spec.get("physical", (-math.inf, math.inf))
    return Quality.valid if lo <= value <= hi else Quality.invalid


def validate_sample(values: dict[str, Any], specs: dict[str, dict], sensor_ids) -> dict[str, Quality]:
    """Quality for every registered sensor; absent keys count as missing."""
    return {sid: validate(values.get(sid), specs.get(sid)) for sid in sensor_ids}
