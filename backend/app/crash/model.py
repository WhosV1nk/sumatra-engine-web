"""Crash model parameters (app/data/crash_model_v1.json)."""

import json
from functools import lru_cache
from pathlib import Path

MODEL_PATH = Path(__file__).resolve().parent.parent / "data" / "crash_model_v1.json"


@lru_cache
def crash_model() -> dict:
    return json.loads(MODEL_PATH.read_text(encoding="utf-8"))
