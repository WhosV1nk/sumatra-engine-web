"""Vehicle configuration registry and the Sprint 1 baseline health assessment.

The health logic here is deliberately simple and transparent (PRD §5.4). It is
replaced by the rule-based intelligence engine in Milestone 3; the contract
(`HealthAssessment`, `VehicleHealth`) stays the same.
"""

import json
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

from .schemas import (
    Component,
    DataSource,
    HealthAssessment,
    HealthStatus,
    Sensor,
    SensorStatus,
    Vehicle,
    VehicleHealth,
    VehicleState,
)

CONFIG_PATH = Path(__file__).parent / "data" / "vehicle_config_v1.json"
HEALTH_METHOD = "baseline_seed_v1"
DISCLAIMER = (
    "Prototype weighted index computed from simulated baseline values. "
    "Not a certified roadworthiness assessment."
)

# Status bands for a 0-100 health value. Lower bound inclusive.
STATUS_BANDS: list[tuple[float, HealthStatus]] = [
    (90, HealthStatus.normal),
    (75, HealthStatus.attention),
    (50, HealthStatus.degraded),
    (0, HealthStatus.critical),
]


def status_for(value: float | None) -> HealthStatus:
    if value is None:
        return HealthStatus.unknown
    for lower, status in STATUS_BANDS:
        if value >= lower:
            return status
    return HealthStatus.critical


def weighted_health(values: dict[str, float], weights: dict[str, float]) -> float:
    """H_vehicle = sum(w_i * H_i), weights renormalised over the components present."""
    present = {cid: w for cid, w in weights.items() if cid in values}
    total = sum(present.values())
    if total <= 0:
        raise ValueError("no weighted components with health values")
    return sum(values[cid] * w for cid, w in present.items()) / total


class Registry:
    def __init__(self, raw: dict):
        self._raw = raw
        self.vehicle = Vehicle(**raw["vehicle"])
        vid = self.vehicle.vehicle_id

        self.sensors: dict[str, Sensor] = {
            s["sensor_id"]: Sensor(
                vehicle_id=vid,
                status=SensorStatus.simulated,
                source=DataSource.simulation,
                **s,
            )
            for s in raw["sensors"]
        }
        self.weights: dict[str, float] = {}
        self.components: dict[str, Component] = {}
        for c in raw["components"]:
            c = dict(c)
            self.weights[c["component_id"]] = c.pop("health_weight")
            sensor_ids = [
                s.sensor_id for s in self.sensors.values() if c["component_id"] in s.component_ids
            ]
            self.components[c["component_id"]] = Component(
                vehicle_id=vid, sensor_ids=sensor_ids, **c
            )
        self.baseline: dict[str, float] = raw["baseline_health"]["values"]
        self._validate()

    def _validate(self) -> None:
        nodes = [c.mapped_3d_node for c in self.components.values()]
        if len(nodes) != len(set(nodes)):
            raise ValueError("duplicate mapped_3d_node in vehicle config")
        for s in self.sensors.values():
            unknown = set(s.component_ids) - self.components.keys()
            if unknown:
                raise ValueError(f"{s.sensor_id} maps to unknown components {unknown}")
        unknown = set(self.baseline) - self.components.keys()
        if unknown:
            raise ValueError(f"baseline health for unknown components {unknown}")

    def component_health(self, component_id: str, now: datetime | None = None) -> HealthAssessment:
        now = now or datetime.now(UTC)
        value = self.baseline.get(component_id)
        return HealthAssessment(
            component_id=component_id,
            timestamp=now,
            health_value=value if value is not None else 0,
            status=status_for(value),
            confidence=None,  # baseline seed carries no model confidence
            method=HEALTH_METHOD,
            source=DataSource.simulation,
            supporting_sensor_ids=self.components[component_id].sensor_ids,
        )

    def vehicle_health(self) -> VehicleHealth:
        now = datetime.now(UTC)
        index = round(weighted_health(self.baseline, self.weights), 1)
        return VehicleHealth(
            vehicle_id=self.vehicle.vehicle_id,
            timestamp=now,
            health_index=index,
            status=status_for(index),
            method=f"weighted_sum/{HEALTH_METHOD}",
            disclaimer=DISCLAIMER,
            source=DataSource.simulation,
            components=[self.component_health(cid, now) for cid in self.components],
        )

    def vehicle_state(
        self, simulation_id: str, simulation_active: bool, statuses: dict[str, SensorStatus]
    ) -> VehicleState:
        health = self.vehicle_health()
        available = sum(
            st in (SensorStatus.active, SensorStatus.simulated) for st in statuses.values()
        )
        return VehicleState(
            vehicle_id=self.vehicle.vehicle_id,
            timestamp=health.timestamp,
            status=health.status,
            mode="normal",
            simulation_id=simulation_id,
            simulation_active=simulation_active,
            source=DataSource.simulation,
            sensors_total=len(self.sensors),
            sensors_available=available,
        )


@lru_cache
def get_registry() -> Registry:
    return Registry(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))
