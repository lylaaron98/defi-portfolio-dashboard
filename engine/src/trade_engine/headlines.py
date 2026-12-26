"""Headlines from news sites, kept in a file on this computer for a week.

News sites publish all day. In the main database they'd keep a hosted one awake, and it would run
out of free hours. So they stay here, with only a title and a link, and no trading rule can use
them. Official releases that rules may use one day are in `news_store.py`.
"""

import sqlite3
import threading
from abc import ABC, abstractmethod
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import closing, contextmanager
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from statistics import median
from time import monotonic

from trade_engine.news import NewsError, checked
from trade_engine.news_status import SourceStatus
from trade_engine.news_store import Speed, is_steady
from trade_engine.originals import Original, data_folder
from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

CHOICE = "NEWS_SITES"
_KEPT = timedelta(days=7)
_LONGEST_PAUSE = 600.0


@dataclass(frozen=True, slots=True, kw_only=True)
class Headline:
    source: str
    id: str
    title: str
    link: str
    published_at: datetime

    def __post_init__(self) -> None:
        title, at = checked(self.id, self.title, self.link, self.published_at)
        object.__setattr__(self, "title", title)
        object.__setattr__(self, "published_at", at)


@dataclass(frozen=True, slots=True, kw_only=True)
class SeenHeadline:
    item: Headline
    seen_at: datetime
    checked_before: datetime | None

    @property
    def steady(self) -> bool:
        return is_steady(self.seen_at, self.checked_before)


class HeadlineSource(ABC):
    """One site's list of headlines. Each one is built in `adapters`."""

    name: str
    publisher: str
    official: bool
    """True when it speaks for itself, such as a central bank. Those are on without being chosen."""
    seconds_between: float

    @abstractmethod
    def fetch(self) -> Original:
        """The list as it is now. Raises SourceError."""

    @abstractmethod
    def read(self, original: Original) -> Sequence[Headline]:
        """The headlines in one response. Raises NewsError."""


def chosen(env: Mapping[str, str], sources: Sequence[HeadlineSource]) -> list[HeadlineSource]:
    """The official ones, and the news sites the owner named."""
    names = {name.strip().lower() for name in env.get(CHOICE, "").split(",")} - {""}
    sites = [source.name for source in sources if not source.official]
    if not names <= {*sites, "all"}:
        raise SettingsError(f"{CHOICE} in .env can only hold: all, {', '.join(sites)}.")
    return [each for each in sources if each.official or each.name in names or "all" in names]


class HeadlineStore:
    def __init__(self, env: Mapping[str, str]) -> None:
        self._path = data_folder(env) / "headlines.sqlite"

    def save(self, found: Sequence[SeenHeadline], now: datetime) -> int:
        """Store what's new, and say how many that was. The first copy of each stays as it was."""
        self._path.parent.mkdir(parents=True, exist_ok=True)
        with self._open(self._path) as file, file:
            file.execute(
                "CREATE TABLE IF NOT EXISTS headline (number INTEGER PRIMARY KEY AUTOINCREMENT,"
                " source TEXT, id TEXT, title TEXT, link TEXT, published_at REAL, seen_at REAL,"
                " checked_before REAL, UNIQUE (source, id))"
            )
            file.execute(
                "DELETE FROM headline WHERE published_at < ?", ((now - _KEPT).timestamp(),)
            )
            before = file.total_changes
            file.executemany(
                "INSERT OR IGNORE INTO headline"
                " (source, id, title, link, published_at, seen_at, checked_before)"
                " VALUES (?, ?, ?, ?, ?, ?, ?)",
                [
                    (
                        seen.item.source,
                        seen.item.id,
                        seen.item.title,
                        seen.item.link,
                        seen.item.published_at.timestamp(),
                        seen.seen_at.timestamp(),
                        seen.checked_before and seen.checked_before.timestamp(),
                    )
                    for seen in found
                    if seen.item.published_at >= now - _KEPT
                ],
            )
            return file.total_changes - before

    def newest(self) -> int:
        """A number that goes up whenever something is stored."""
        rows = self._read("SELECT max(number) FROM headline")
        return rows[0][0] or 0 if rows else 0

    def latest(self, limit: int) -> list[SeenHeadline]:
        rows = self._read(
            "SELECT source, id, title, link, published_at, seen_at, checked_before FROM headline"
            " ORDER BY published_at DESC, number DESC LIMIT ?",
            limit,
        )
        return [
            SeenHeadline(
                item=Headline(
                    source=source, id=id_, title=title, link=link, published_at=_moment(out)
                ),
                seen_at=_moment(seen),
                checked_before=None if before is None else _moment(before),
            )
            for source, id_, title, link, out, seen, before in rows
        ]

    def speeds(self) -> list[Speed]:
        """How long after publishing each source's headlines arrived, while it was being checked."""
        waits: dict[str, list[float]] = {}
        for source, out, seen, before in self._read(
            "SELECT source, published_at, seen_at, checked_before FROM headline"
            " WHERE checked_before IS NOT NULL"
        ):
            if is_steady(_moment(seen), _moment(before)):
                waits.setdefault(source, []).append(seen - out)
        return [
            Speed(name, len(each), median(each), max(each)) for name, each in sorted(waits.items())
        ]

    def _read(self, question: str, *values: object) -> list[tuple]:  # type: ignore[type-arg]
        if not self._path.exists():
            return []
        with self._open(self._path) as file:
            try:
                return file.execute(question, values).fetchall()
            except sqlite3.OperationalError as error:
                if "no such table" in str(error):
                    return []
                raise

    @staticmethod
    @contextmanager
    def _open(path: Path) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(path, timeout=5)) as file:
            # Lets the app's server read while the collector writes.
            file.execute("PRAGMA journal_mode = WAL")
            yield file


class HeadlineFollower:
    """Checks one site over and over. Only `status` is for other threads to read."""

    def __init__(
        self,
        source: HeadlineSource,
        store: HeadlineStore,
        say: Callable[[str], None],
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.status = SourceStatus(source.name, source.publisher)
        self._source = source
        self._store = store
        self._say = say
        self._clock = clock
        self._checked: datetime | None = None
        self._body = b""

    def check(self) -> None:
        """Look once. Raises SourceError, NewsError or a file error."""
        original = self._source.fetch()
        now = original.received_at
        if original.body != self._body:
            found = [
                SeenHeadline(
                    # A site can stamp a story a little ahead of this computer's clock.
                    item=replace(item, published_at=min(item.published_at, now)),
                    seen_at=now,
                    checked_before=self._checked,
                )
                for item in self._source.read(original)
            ]
            count = self._store.save(found, now)
            if count:
                self._say(f"{self._source.publisher}: {count} new.")
            # Only now, so that a failure is tried again on the same page.
            self._body = original.body
        self._checked = now
        self.status.checked_at = now.isoformat()

    def run(self, stop: threading.Event) -> None:
        failures = 0
        while not stop.is_set():
            started = monotonic()
            self.status.problem = self._attempt()
            failures = failures + 1 if self.status.problem else 0
            pause = self._source.seconds_between
            if failures:
                pause = max(pause, min(_LONGEST_PAUSE, 10.0 * 2**failures))
            stop.wait(max(0.0, started + pause - monotonic()))

    def _attempt(self) -> str | None:
        """Look, or say what went wrong. One site must never stop for good while the rest run."""
        try:
            self.check()
        except (SourceError, NewsError) as error:
            return str(error)
        except (OSError, sqlite3.Error) as error:
            return f"Can't write to the data folder ({type(error).__name__})."
        except Exception as error:
            return f"An unexpected problem ({type(error).__name__}). It will be tried again."
        return None


def _moment(seconds: float) -> datetime:
    return datetime.fromtimestamp(seconds, UTC)
