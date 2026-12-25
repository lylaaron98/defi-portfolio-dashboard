"""Downloads past prices and carries on where it stopped.

Every stretch of time asked for gets a row in `engine.download`. Only a finished one counts as
done, so whatever was interrupted is asked for again. Saving a price twice changes nothing.
"""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta

import psycopg

from trade_engine.instruments import Instrument
from trade_engine.originals import Original, OriginalStore
from trade_engine.price_source import PriceSource, SourceError
from trade_engine.prices import Price, PriceError
from trade_engine.sources import keep_and_save

type Stretch = tuple[datetime, datetime]
"""From the first moment up to, but not including, the second."""

_SECONDS = 60


class DownloadError(Exception):
    """The download can't start."""


@dataclass(frozen=True, slots=True)
class Stored:
    """What the database holds for one instrument from one source."""

    prices: int
    first: datetime | None
    last: datetime | None


def start_downloading(connection: psycopg.Connection, source: PriceSource) -> None:
    """Make sure this is the only download, then tidy up after any that was cut off.

    The connection must be in autocommit mode, so that finished work is kept if it stops. The
    claim ends when the connection does.
    """
    if not connection.autocommit:
        raise ValueError("A download needs a connection in autocommit mode.")
    row = connection.execute(
        "SELECT pg_try_advisory_lock(hashtext('trade_engine.download'))"
    ).fetchone()
    if row != (True,):
        raise DownloadError("Another download is already running in this database.")
    connection.execute(
        "UPDATE engine.download SET status = 'failed', finished_at = now(),"
        " problem = 'It was stopped before it finished.'"
        " WHERE status = 'running' AND source = %s",
        (source.name,),
    )


def still_needed(
    connection: psycopg.Connection,
    source: PriceSource,
    instrument: Instrument,
    start: datetime,
    end: datetime,
) -> list[Stretch]:
    """The parts from `start` to `end` with no finished download, a month at most in each. From a
    source with a big file for each day, it's a day at most."""
    gaps = not_downloaded(connection, source.name, instrument, start, end)
    split = _days if source.offers.megabytes_a_day else _months
    return [part for gap in gaps for part in split(*gap)]


def not_downloaded(
    connection: psycopg.Connection,
    source: str,
    instrument: Instrument,
    start: datetime,
    end: datetime,
) -> list[Stretch]:
    """The parts from `start` to `end` with no finished download, each as long as it can be."""
    done = connection.execute(
        "SELECT covers_from, covers_to FROM engine.download"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE name = %s AND source = %s AND seconds = %s AND status = 'done'"
        " ORDER BY covers_from",
        (instrument.id, source, _SECONDS),
    ).fetchall()
    return list(_gaps(start, end, done))


def download(
    connection: psycopg.Connection,
    store: OriginalStore,
    source: PriceSource,
    instrument: Instrument,
    stretch: Stretch,
) -> int:
    """Download and save one stretch, and give the number of prices received."""
    received = 0

    def read(original: Original) -> Iterable[Price]:
        nonlocal received
        prices = list(source.read(original))
        received += len(prices)
        return prices

    number = _begin(connection, source, instrument, stretch)
    try:
        for original in source.fetch(instrument, *stretch):
            keep_and_save(connection, store, read, original, source.read_pools)
    except (SourceError, PriceError) as error:
        _finish(connection, number, "failed", received, str(error))
        raise
    _finish(connection, number, "done", received)
    return received


def stored(connection: psycopg.Connection, source: PriceSource, instrument: Instrument) -> Stored:
    row = connection.execute(
        "SELECT count(*), min(starts_at), max(starts_at) FROM engine.price"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE name = %s AND source = %s AND seconds = %s",
        (instrument.id, source.name, _SECONDS),
    ).fetchone()
    assert row is not None  # noqa: S101
    return Stored(*row)


def _begin(
    connection: psycopg.Connection, source: PriceSource, instrument: Instrument, stretch: Stretch
) -> int:
    connection.execute(
        "INSERT INTO engine.instrument (name) VALUES (%s) ON CONFLICT (name) DO NOTHING",
        (instrument.id,),
    )
    row = connection.execute(
        "INSERT INTO engine.download"
        " (source, instrument_id, seconds, covers_from, covers_to, status)"
        " SELECT %s, id, %s, %s, %s, 'running' FROM engine.instrument WHERE name = %s"
        " RETURNING id",
        (source.name, _SECONDS, *stretch, instrument.id),
    ).fetchone()
    assert row is not None  # noqa: S101
    return int(row[0])


def _finish(
    connection: psycopg.Connection,
    number: int,
    status: str,
    received: int,
    problem: str | None = None,
) -> None:
    connection.execute(
        "UPDATE engine.download SET status = %s, finished_at = now(), prices_received = %s,"
        " problem = %s WHERE id = %s",
        (status, received, problem, number),
    )


def _gaps(start: datetime, end: datetime, done: Iterable[Stretch]) -> Iterator[Stretch]:
    """What `done`, in order of its starts, leaves uncovered."""
    for covered_from, covered_to in done:
        if start < min(covered_from, end):
            yield start, min(covered_from, end)
        start = max(start, covered_to)
    if start < end:
        yield start, end


def _days(start: datetime, end: datetime) -> Iterator[Stretch]:
    start, end = start.astimezone(UTC), end.astimezone(UTC)
    while start < end:
        midnight = datetime.combine(start.date(), time(), UTC)
        until = min(midnight + timedelta(days=1), end)
        yield start, until
        start = until


def _months(start: datetime, end: datetime) -> Iterator[Stretch]:
    start, end = start.astimezone(UTC), end.astimezone(UTC)
    while start < end:
        year, month = divmod(start.year * 12 + start.month, 12)
        until = min(datetime(year, month + 1, 1, tzinfo=UTC), end)
        yield start, until
        start = until
