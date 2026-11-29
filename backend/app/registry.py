"""Vehicle configuration registry: components, sensors, 3D mapping, weights,
baseline condition, validation limits and anomaly-rule thresholds.

Health itself is assessed by app.intel.health from live data (Milestone 3).
"""

import json
from functools import lru_cache
from pathlib import Path

from .schemas import (
    Component,
    DataSource,
    HealthStatus,
    Sensor,
    SensorStatus,
    Vehicle,
    VehicleHealth,
    VehicleState,
)

CONFIG_PATH = Path(__file__).parent / "data" / "vehicle_config_v1.json"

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
        self.validation: dict[str, dict] = {
            k: v for k, v in raw.get("validation", {}).items() if not k.startswith("_")
        }
        self.rules: dict = raw["anomaly_rules"]
        self.predictive: dict = raw["predictive"]
        self._validate()

    def _validate(self) -> None:
        nodes = [c.mapped_3d_node for c in self.components.values()]
        if len(nodes) != len(set(nodes)):
            raise ValueError("duplicate mapped_3d_node in vehicle config")
        for s in self.sensors.values():
            unknown = set(s.component_ids) - self.components.keys()
            if unknown:
                raise ValueError(f"{s.sensor_id} maps to unknown components {unknown}")
        unknown = set(self.validation) - self.sensors.keys()
        if unknown:
            raise ValueError(f"validation rules for unknown sensors {unknown}")
        for ind in self.predictive["indicators"]:
            if ind["component_id"] not in self.components or ind["sensor_id"] not in self.sensors:
                raise ValueError(f"indicator {ind['indicator_id']} references unknown ids")
        unknown = set(self.baseline) - self.components.keys()
        if unknown:
            raise ValueError(f"baseline health for unknown components {unknown}")

    def vehicle_state(
        self,
        health: VehicleHealth,
        simulation_id: str,
        simulation_active: bool,
        mode: str,
        statuses: dict[str, SensorStatus],
        active_incident_id: str | None = None,
    ) -> VehicleState:
        available = sum(
            st in (SensorStatus.active, SensorStatus.simulated) for st in statuses.values()
        )
        return VehicleState(
            vehicle_id=self.vehicle.vehicle_id,
            timestamp=health.timestamp,
            status=health.status,
            mode=mode,
            simulation_id=simulation_id,
            simulation_active=simulation_active,
            active_incident_id=active_incident_id,
            source=DataSource.simulation,
            sensors_total=len(self.sensors),
            sensors_available=available,
        )


@lru_cache
def get_registry() -> Registry:
    return Registry(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))
