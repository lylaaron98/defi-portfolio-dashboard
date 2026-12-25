"""What the collector is doing, in a small file that the app's server reads.

It changes every few seconds, so it stays on this computer and doesn't keep a hosted database awake.
"""

import json
import os
import time
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from trade_engine.originals import data_folder

_FILE = "news-status.json"
_STILL_RUNNING = timedelta(seconds=45)


@dataclass(slots=True)
class SourceStatus:
    name: str
    publisher: str
    checked_at: str | None = None
    problem: str | None = None


@dataclass(slots=True)
class Status:
    written_at: str
    saved_at: str | None = None
    """When news was last stored. The server reads the database again when this changes."""
    sources: Sequence[SourceStatus] = field(default_factory=list)
    alerts: str = "off"
    """`on`, `off`, or what's wrong."""
    events: Sequence[Mapping[str, str]] = field(default_factory=list)

    def running(self, now: datetime) -> bool:
        return now - datetime.fromisoformat(self.written_at) < _STILL_RUNNING


def write_status(env: Mapping[str, str], status: Status) -> None:
    path = _path(env)
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".partial")
    partial.write_text(json.dumps(asdict(status)), encoding="utf-8")
    try:
        os.replace(partial, path)
    except PermissionError:
        pass  # Windows refuses while the server reads it. The next one is seconds away.


def read_status(env: Mapping[str, str]) -> Status | None:
    """The latest, or None if the collector has never run here."""
    for attempt in range(3):
        try:
            content: dict[str, Any] = json.loads(_path(env).read_text(encoding="utf-8"))
            sources = [SourceStatus(**each) for each in content.pop("sources")]
            return Status(sources=sources, **content)
        except PermissionError:
            time.sleep(0.05 * (attempt + 1))
        except (FileNotFoundError, ValueError, KeyError, TypeError):
            return None
    return None


def _path(env: Mapping[str, str]) -> Path:
    return data_folder(env) / _FILE
