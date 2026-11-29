"""Test setup: isolated SQLite file and instant crash playback."""

import os
import tempfile
from pathlib import Path

_DB = Path(tempfile.mkdtemp(prefix="sumatra-test-")) / "test.db"
os.environ["SUMATRA_DB"] = str(_DB)  # must be set before app.store.get_store() is first called

import pytest


@pytest.fixture(autouse=True, scope="session")
def _instant_crash_playback():
    from app.main import get_crash

    get_crash().playback = 0
    yield
