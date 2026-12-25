"""Saves prices to the database and reads them back."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

import psycopg
from psycopg import sql

from trade_engine.instruments import Instrument
from trade_engine.prices import Price, PriceError, PriceKind

_KEY = {
    "instrument_id": "bigint",
    "seconds": "integer",
    "starts_at": "timestamptz",
    "source": "text",
    "kind": "text",
}
_VALUES = {
    "known_at": "timestamptz",
    "open": "numeric",
    "high": "numeric",
    "low": "numeric",
    "close": "numeric",
    "volume": "numeric",
    "average": "numeric",
    "trades": "bigint",
    "bid": "numeric",
    "ask": "numeric",
    "bid_size": "numeric",
    "ask_size": "numeric",
}
_ALL = _KEY | _VALUES


def _columns(names: Iterable[str], prefix: str | None = None) -> sql.Composed:
    parts = [sql.Identifier(prefix, name) if prefix else sql.Identifier(name) for name in names]
    return sql.SQL(", ").join(parts)


# A price that is saved again is left alone if nothing changed. If the source has corrected it,
# the new figures win, and the caller is told how many changed. The prices arrive as one list for
# each column. A temporary table would slow down a rebuild, which saves thousands of times over.
_MERGE = sql.SQL("""
    INSERT INTO engine.price AS stored ({all})
    SELECT * FROM unnest({lists})
    ON CONFLICT ({key}) DO UPDATE SET ({values}) = ROW({new})
    WHERE ({old}) IS DISTINCT FROM ({new})
    RETURNING stored.xmax = 0
""").format(
    all=_columns(_ALL),
    lists=sql.SQL(", ").join(sql.SQL("%s::" + kind + "[]") for kind in _ALL.values()),
    key=_columns(_KEY),
    values=_columns(_VALUES),
    old=_columns(_VALUES, "stored"),
    new=_columns(_VALUES, "excluded"),
)
_LOAD = sql.SQL("""
    SELECT name, starts_at, {values}
    FROM engine.price JOIN engine.instrument ON instrument.id = instrument_id
    WHERE name = ANY(%s) AND source = %s AND kind = %s AND seconds = %s
        AND starts_at >= %s AND starts_at < %s
    ORDER BY name, starts_at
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
        rows = [
            (
                ids[price.instrument],
                price.seconds,
                price.starts_at,
                price.source,
                price.kind.value,
                *(getattr(price, name) for name in _VALUES),
            )
            for price in unique
        ]
        cursor.execute(_MERGE, [list(column) for column in zip(*rows, strict=True)])
        is_new = [bool(row[0]) for row in cursor.fetchall()]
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
    found = load_many(
        connection, [instrument], source=source, start=start, end=end, kind=kind, seconds=seconds
    )
    return found.get(instrument, [])


def load_many(
    connection: psycopg.Connection,
    instruments: Iterable[Instrument],
    *,
    source: str,
    start: datetime,
    end: datetime,
    kind: PriceKind = PriceKind.TRADE,
    seconds: int = 60,
) -> dict[Instrument, list[Price]]:
    """The same for several at once. One with no prices is left out."""
    if start.utcoffset() is None or end.utcoffset() is None:
        raise PriceError("The start and end both need a time zone.")
    by_name = {instrument.id: instrument for instrument in instruments}
    rows = connection.execute(
        _LOAD, (list(by_name), source, kind.value, seconds, start, end)
    ).fetchall()
    found: dict[Instrument, list[Price]] = {}
    for name, starts_at, *values in rows:
        price = Price(
            instrument=by_name[name],
            source=source,
            kind=kind,
            seconds=seconds,
            starts_at=starts_at,
            **dict(zip(_VALUES, values, strict=True)),
        )
        found.setdefault(price.instrument, []).append(price)
    return found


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
