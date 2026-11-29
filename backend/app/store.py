"""SQLite persistence for incidents and replay datasets (PRD §8.3: SQLite for V0.x).

Records are stored as validated JSON documents plus a few indexed columns. The
path comes from SUMATRA_DB (default backend/data/sumatra.db).
"""

from __future__ import annotations

import os
import sqlite3
import threading
from functools import lru_cache
from pathlib import Path
from typing import ClassVar

from .schemas import Incident, IncidentStatus, IncidentSummary, ReplayData

DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "sumatra.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS incidents (
    incident_id    TEXT PRIMARY KEY,
    seq            INTEGER NOT NULL UNIQUE,
    vehicle_id     TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    status         TEXT NOT NULL,
    severity       TEXT NOT NULL,
    classification TEXT NOT NULL,
    body           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS incidents_vehicle ON incidents (vehicle_id, seq DESC);
CREATE TABLE IF NOT EXISTS replays (
    incident_id TEXT PRIMARY KEY REFERENCES incidents (incident_id) ON DELETE CASCADE,
    body        TEXT NOT NULL
);
"""


class IncidentStore:
    def __init__(self, path: str | Path):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = sqlite3.connect(self.path, check_same_thread=False)
        self._db.execute("PRAGMA foreign_keys = ON")
        self._db.executescript(SCHEMA)

    def next_id(self) -> tuple[int, str]:
        with self._lock:
            (seq,) = self._db.execute("SELECT COALESCE(MAX(seq), 0) + 1 FROM incidents").fetchone()
        return seq, f"INC-{seq:04d}"

    def save(self, seq: int, incident: Incident, replay: ReplayData) -> None:
        with self._lock, self._db:
            self._db.execute(
                "INSERT INTO incidents VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    incident.incident_id,
                    seq,
                    incident.vehicle_id,
                    incident.timestamp.isoformat(),
                    incident.status.value,
                    incident.severity.value,
                    incident.classification,
                    incident.model_dump_json(),
                ),
            )
            self._db.execute("INSERT INTO replays VALUES (?, ?)", (incident.incident_id, replay.model_dump_json()))

    # whitelisted sort expressions (never interpolate user input into SQL)
    SORTS: ClassVar[dict[str, str]] = {
        "timestamp": "seq",
        "incident_id": "seq",
        "severity": "CASE severity WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END",
        "classification": "classification",
        "status": "CASE status WHEN 'new' THEN 1 WHEN 'under_review' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END",
    }

    def list(
        self,
        vehicle_id: str | None = None,
        status: str | None = None,
        limit: int = 50,
        offset: int = 0,
        *,
        q: str | None = None,
        classification: str | None = None,
        severity: str | None = None,
        sort: str = "timestamp",
        order: str = "desc",
    ) -> tuple[list[IncidentSummary], int]:
        where, args = [], []
        for col, val in (
            ("vehicle_id", vehicle_id),
            ("status", status),
            ("classification", classification),
            ("severity", severity),
        ):
            if val:
                where.append(f"{col} = ?")
                args.append(val)
        if q:
            where.append("(incident_id LIKE ? OR classification LIKE ? OR vehicle_id LIKE ?)")
            like = f"%{q.strip().replace(' ', '_')}%"
            args += [like, like, like]
        clause = f"WHERE {' AND '.join(where)}" if where else ""
        sort_sql = self.SORTS.get(sort, "seq")
        direction = "ASC" if order == "asc" else "DESC"
        with self._lock:
            (total,) = self._db.execute(f"SELECT COUNT(*) FROM incidents {clause}", args).fetchone()
            rows = self._db.execute(
                f"SELECT body FROM incidents {clause} ORDER BY {sort_sql} {direction}, seq DESC LIMIT ? OFFSET ?",
                [*args, limit, offset],
            ).fetchall()
        return [IncidentSummary.model_validate_json(r[0]) for r in rows], total

    def delete(self, incident_id: str) -> bool:
        with self._lock, self._db:
            cur = self._db.execute("DELETE FROM incidents WHERE incident_id = ?", (incident_id,))
        return cur.rowcount > 0

    def get(self, incident_id: str) -> Incident | None:
        with self._lock:
            row = self._db.execute("SELECT body FROM incidents WHERE incident_id = ?", (incident_id,)).fetchone()
        return Incident.model_validate_json(row[0]) if row else None

    def replay(self, incident_id: str) -> ReplayData | None:
        with self._lock:
            row = self._db.execute("SELECT body FROM replays WHERE incident_id = ?", (incident_id,)).fetchone()
        return ReplayData.model_validate_json(row[0]) if row else None

    def update_status(self, incident_id: str, status: IncidentStatus) -> Incident | None:
        inc = self.get(incident_id)
        if inc is None:
            return None
        inc.status = status
        with self._lock, self._db:
            self._db.execute(
                "UPDATE incidents SET status = ?, body = ? WHERE incident_id = ?",
                (status.value, inc.model_dump_json(), incident_id),
            )
        return inc

    def clear(self) -> None:
        """Test helper."""
        with self._lock, self._db:
            self._db.execute("DELETE FROM replays")
            self._db.execute("DELETE FROM incidents")


@lru_cache
def get_store() -> IncidentStore:
    return IncidentStore(os.getenv("SUMATRA_DB", str(DEFAULT_DB)))
