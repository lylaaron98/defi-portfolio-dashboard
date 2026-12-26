"""Stored prices made ready to draw: fewer, longer bars for longer ranges.

These are for looking at. A trading rule reads whole minutes from `price_store` instead.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import psycopg

from trade_engine.instruments import Instrument


@dataclass(frozen=True, slots=True)
class Range:
    """How far back a chart goes, and how much time each bar covers."""

    back: str
    minutes: int | None
    """None makes one bar for each day."""
    opens: str = "09:30"
    closes: str = "16:00"


# One day includes early and late trading. Longer ranges keep to the main session, so that a day's
# last bar ends at its 4 pm price.
RANGES: Mapping[str, Range] = {
    "1d": Range("1 day", 1, "04:00", "20:00"),
    "1w": Range("7 days", 5),
    "1m": Range("1 month", 30),
    "6m": Range("6 months", None),
    "1y": Range("1 year", None),
    "2y": Range("2 years", None),
}


# The app joins these into every other length, such as 2 minutes or a week. The time is how far back
# one answer goes, and the app asks again for what's older. Candles shorter than 30 minutes include
# early and late trading.
CANDLES: Mapping[str, Range] = {
    "1": Range("5 days", 1, "04:00", "20:00"),
    "5": Range("21 days", 5, "04:00", "20:00"),
    "30": Range("4 months", 30),
    "day": Range("2 years", None),
}


@dataclass(frozen=True, slots=True)
class Bar:
    starts_at: datetime
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: Decimal | None = None
    """How many were traded. None once any minute in it didn't say."""


@dataclass(frozen=True, slots=True)
class DayClose:
    """The last price of a day's main session. `day` is the date in New York."""

    day: date
    price: Decimal


@dataclass(frozen=True, slots=True)
class Chart:
    minutes: int | None
    bars: tuple[Bar, ...]
    closes: tuple[DayClose, ...]
    """The last two days' closes, newest first, to compare a price with."""


@dataclass(frozen=True, slots=True)
class Candles:
    minutes: int | None
    bars: tuple[Bar, ...]
    more: bool
    """True when older prices are stored."""


# Times are stored in UTC. New York's clock decides which day and session a minute belongs to.
_MINUTES = """
    SELECT starts_at, open, high, low, close, volume,
        (starts_at AT TIME ZONE 'America/New_York') AS local
    FROM engine.price
    WHERE instrument_id = (SELECT id FROM engine.instrument WHERE name = %(name)s)
        AND seconds = 60 AND source = %(source)s AND kind = 'trade'
"""

_LAST_DAY = f"""
    SELECT local::date FROM ({_MINUTES}) AS minute
    WHERE local::time >= '09:30' AND local::time < '16:00'
        AND starts_at < COALESCE(%(before)s::timestamptz, 'infinity')
    ORDER BY starts_at DESC LIMIT 1
"""  # noqa: S608

# The first line of conditions repeats the second in UTC, so the database can use its index.
_BARS = f"""
    SELECT min(starts_at), (array_agg(open ORDER BY starts_at))[1], max(high), min(low),
        (array_agg(close ORDER BY starts_at DESC))[1],
        CASE WHEN count(volume) = count(*) THEN sum(volume) END
    FROM ({_MINUTES}
        AND starts_at >= %(last)s::date - %(back)s::interval
        AND starts_at < %(last)s::date + interval '2 days'
    ) AS minute
    WHERE local::date > %(last)s::date - %(back)s::interval AND local::date <= %(last)s::date
        AND local::time >= %(opens)s::time AND local::time < %(closes)s::time
    GROUP BY CASE WHEN %(minutes)s::int IS NULL THEN local::date::timestamp
        ELSE date_bin(%(minutes)s::int * interval '1 minute', local, '2000-01-01') END
    ORDER BY 1
"""  # noqa: S608


def load_chart(
    connection: psycopg.Connection, instrument: Instrument, source: str, shown: Range
) -> Chart | None:
    """The bars up to the last stored day, or None if nothing is stored."""
    last = _last_day(connection, instrument, source)
    if last is None:
        return None

    def bars(range_: Range) -> tuple[Bar, ...]:
        return _bars(connection, instrument, source, last, range_)

    # Ten days always hold two trading days, whatever the holidays.
    closes = [DayClose(bar.starts_at.date(), bar.close) for bar in bars(Range("10 days", None))]
    return Chart(shown.minutes, bars(shown), tuple(reversed(closes[-2:])))


def load_candles(
    connection: psycopg.Connection,
    instrument: Instrument,
    source: str,
    shown: Range,
    before: datetime | None = None,
) -> Candles | None:
    """The latest bars that start before a time, or None if there are none."""
    last = _last_day(connection, instrument, source, before)
    if last is None:
        return None
    bars = tuple(
        bar
        for bar in _bars(connection, instrument, source, last, shown)
        if before is None or bar.starts_at < before
    )
    older = _last_day(connection, instrument, source, bars[0].starts_at) if bars else None
    return Candles(shown.minutes, bars, older is not None)


def _last_day(
    connection: psycopg.Connection,
    instrument: Instrument,
    source: str,
    before: datetime | None = None,
) -> date | None:
    """The latest stored day with a main session, counting only what starts before a time."""
    names = {"name": instrument.id, "source": source, "before": before}
    row = connection.execute(_LAST_DAY, names).fetchone()
    return row[0] if row else None


def _bars(
    connection: psycopg.Connection, instrument: Instrument, source: str, last: date, range_: Range
) -> tuple[Bar, ...]:
    wanted: dict[str, Any] = {
        "name": instrument.id,
        "source": source,
        "last": last,
        "back": range_.back,
        "minutes": range_.minutes,
        "opens": range_.opens,
        "closes": range_.closes,
    }
    return tuple(Bar(*found) for found in connection.execute(_BARS, wanted))
