"""Saves prices to the database and reads them back."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

import psycopg
from psycopg import sql

from trade_engine.instruments import Instrument
from trade_engine.prices import Price, PriceError, PriceKind

_KEY = ("instrument_id", "seconds", "starts_at", "source", "kind")
_VALUES = (
    "known_at",
    "open",
    "high",
    "low",
    "close",
    "volume",
    "average",
    "trades",
    "bid",
    "ask",
    "bid_size",
    "ask_size",
)


def _columns(names: Iterable[str], prefix: str | None = None) -> sql.Composed:
    parts = [sql.Identifier(prefix, name) if prefix else sql.Identifier(name) for name in names]
    return sql.SQL(", ").join(parts)


# A price that is saved again is left alone if nothing changed. If the source has corrected it,
# the new figures win, and the caller is told how many changed.
_MERGE = sql.SQL("""
    INSERT INTO engine.price AS stored ({all})
    SELECT {all} FROM incoming_price
    ON CONFLICT ({key}) DO UPDATE SET ({values}) = ROW({new})
    WHERE ({old}) IS DISTINCT FROM ({new})
    RETURNING stored.xmax = 0
""").format(
    all=_columns(_KEY + _VALUES),
    key=_columns(_KEY),
    values=_columns(_VALUES),
    old=_columns(_VALUES, "stored"),
    new=_columns(_VALUES, "excluded"),
)
_COPY = sql.SQL("COPY incoming_price ({}) FROM STDIN").format(_columns(_KEY + _VALUES))
_LOAD = sql.SQL("""
    SELECT starts_at, {values}
    FROM engine.price JOIN engine.instrument ON instrument.id = instrument_id
    WHERE name = %s AND source = %s AND kind = %s AND seconds = %s
        AND starts_at >= %s AND starts_at < %s
    ORDER BY starts_at
""").format(values=_columns(_VALUES))


@dataclass(frozen=True, slots=True)
class Saved:
    added: int
    changed: int


def save_prices(connection: psycopg.Connection, prices: Iterable[Price]) -> Saved:
    """Save every price or, if one is refused, none of them."""
    unique = _without_repeats(prices)
    if not unique:
        return Saved(added=0, changed=0)
    with connection.transaction(), connection.cursor() as cursor:
        ids = _instrument_ids(cursor, {price.instrument for price in unique})
        cursor.execute("CREATE TEMP TABLE incoming_price (LIKE engine.price)")
        with cursor.copy(_COPY) as copy:
            for price in unique:
                key = (price.seconds, price.starts_at, price.source, price.kind.value)
                values = (getattr(price, name) for name in _VALUES)
                copy.write_row((ids[price.instrument], *key, *values))
        cursor.execute(_MERGE)
        is_new = [bool(row[0]) for row in cursor.fetchall()]
        cursor.execute("DROP TABLE incoming_price")
    added = sum(is_new)
    return Saved(added=added, changed=len(is_new) - added)


def load_prices(
    connection: psycopg.Connection,
    instrument: Instrument,
    *,
    source: str,
    start: datetime,
    end: datetime,
    kind: PriceKind = PriceKind.TRADE,
    seconds: int = 60,
) -> list[Price]:
    """Prices from one source that start from `start` up to, but not including, `end`."""
    if start.utcoffset() is None or end.utcoffset() is None:
        raise PriceError("The start and end both need a time zone.")
    rows = connection.execute(
        _LOAD, (instrument.id, source, kind.value, seconds, start, end)
    ).fetchall()
    return [
        Price(
            instrument=instrument,
            source=source,
            kind=kind,
            seconds=seconds,
            starts_at=starts_at,
            **dict(zip(_VALUES, values, strict=True)),
        )
        for starts_at, *values in rows
    ]


def _without_repeats(prices: Iterable[Price]) -> list[Price]:
    unique: dict[tuple[object, ...], Price] = {}
    for price in prices:
        key = (price.instrument, price.seconds, price.starts_at, price.source, price.kind)
        if unique.setdefault(key, price) != price:
            raise PriceError(
                f"{price.source} gave two different prices for {price.instrument.id}"
                f" at {price.starts_at}."
            )
    return list(unique.values())


def _instrument_ids(
    cursor: psycopg.Cursor, instruments: Iterable[Instrument]
) -> dict[Instrument, int]:
    by_name = {instrument.id: instrument for instrument in instruments}
    names = sorted(by_name)
    cursor.execute(
        "INSERT INTO engine.instrument (name) SELECT unnest(%s::text[])"
        " ON CONFLICT (name) DO NOTHING",
        (names,),
    )
    cursor.execute("SELECT name, id FROM engine.instrument WHERE name = ANY(%s)", (names,))
    return {by_name[name]: number for name, number in cursor.fetchall()}
