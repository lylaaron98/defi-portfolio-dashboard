"""What each liquidity pool holds, what kind it is and what it charges.

A pool's prices say nothing about its fee, and two pools for the same pair can charge differently,
so this is stored beside them.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

import psycopg

from trade_engine.instruments import InstrumentError, Pool, Token, parse_id

ALL_PRICES = "liquidity across all prices"
"""The `type` of a simple pool, whose money is always spread across every price."""


@dataclass(frozen=True, slots=True, kw_only=True)
class PoolDetails:
    pool: Pool
    source: str
    """Where its prices come from."""
    base: Token
    base_name: str
    """Such as ETH. Prices say what one of these is worth, and volumes count them."""
    quote: Token
    quote_name: str
    exchange: str
    type: str
    """How the pool sets its price, such as concentrated liquidity."""
    fee: Decimal
    """The share of each trade that the trader pays, such as 0.003 for 0.3%."""

    def __post_init__(self) -> None:
        if not (self.fee.is_finite() and 0 <= self.fee < 1):
            raise InstrumentError(f"{self.fee} isn't a pool's fee. 0.3% is written 0.003.")
        if not self.pool.chain_id == self.base.chain_id == self.quote.chain_id:
            raise InstrumentError("A pool and its tokens are all on one blockchain.")
        if self.base == self.quote:
            raise InstrumentError("A pool holds two different tokens.")


@dataclass(frozen=True, slots=True, kw_only=True)
class PoolMinute:
    """What a pool that spreads its money across all prices held after a minute with trades."""

    pool: Pool
    source: str
    starts_at: datetime
    base_held: Decimal
    quote_held: Decimal
    growth: Decimal
    """What the minute's fees multiplied each provider's part of the pool by, such as 1.000001.
    A fee that the exchange keeps isn't in it."""

    @property
    def price(self) -> Decimal:
        """What one of the first token is worth in the second."""
        return self.quote_held / self.base_held


@dataclass(frozen=True, slots=True)
class PoolDay:
    """One whole day in UTC, worked out from its minutes."""

    day: date
    close: Decimal
    volume: Decimal
    """Everything traded, in the second token."""
    trades: int


@dataclass(frozen=True, slots=True)
class StoredPool:
    details: PoolDetails
    first: datetime | None
    last: datetime | None
    """The start of the first and last minute with a trade, or None if no price is stored."""
    days: tuple[PoolDay, ...]
    """The latest ones with a trade, oldest first."""


def save_pools(connection: psycopg.Connection, pools: Iterable[PoolDetails]) -> None:
    """Save each pool's details, replacing any that changed."""
    with connection.transaction():
        for details in pools:
            connection.execute(
                "INSERT INTO engine.instrument (name) VALUES (%s) ON CONFLICT (name) DO NOTHING",
                (details.pool.id,),
            )
            connection.execute(
                "INSERT INTO engine.pool (instrument_id, source, base, base_name, quote,"
                " quote_name, exchange, type, fee)"
                " SELECT id, %s, %s, %s, %s, %s, %s, %s, %s FROM engine.instrument WHERE name = %s"
                " ON CONFLICT (instrument_id, source) DO UPDATE SET (base, base_name, quote,"
                " quote_name, exchange, type, fee) = (excluded.base, excluded.base_name,"
                " excluded.quote, excluded.quote_name, excluded.exchange, excluded.type,"
                " excluded.fee)",
                (
                    details.source,
                    details.base.id,
                    details.base_name,
                    details.quote.id,
                    details.quote_name,
                    details.exchange,
                    details.type,
                    details.fee,
                    details.pool.id,
                ),
            )


def save_minutes(connection: psycopg.Connection, minutes: Iterable[PoolMinute]) -> None:
    """Save what each pool held. Saving a minute again replaces it."""
    rows = [
        (each.pool.id, each.source, each.starts_at, each.base_held, each.quote_held, each.growth)
        for each in minutes
    ]
    if not rows:
        return
    with connection.transaction():
        connection.execute(
            "INSERT INTO engine.instrument (name) SELECT unnest(%s::text[])"
            " ON CONFLICT (name) DO NOTHING",
            (sorted({row[0] for row in rows}),),
        )
        connection.execute(
            "INSERT INTO engine.pool_minute"
            " (instrument_id, source, starts_at, base_held, quote_held, growth)"
            " SELECT id, source, starts_at, base_held, quote_held, growth"
            " FROM unnest(%s::text[], %s::text[], %s::timestamptz[], %s::numeric[],"
            " %s::numeric[], %s::numeric[])"
            " AS new (name, source, starts_at, base_held, quote_held, growth)"
            " JOIN engine.instrument USING (name)"
            " ON CONFLICT (instrument_id, source, starts_at) DO UPDATE"
            " SET (base_held, quote_held, growth)"
            " = (excluded.base_held, excluded.quote_held, excluded.growth)",
            [list(column) for column in zip(*rows, strict=True)],
        )


def load_minutes(
    connection: psycopg.Connection,
    details: PoolDetails,
    start: datetime | None = None,
    end: datetime | None = None,
) -> list[PoolMinute]:
    """In order, from `start` up to, but not including, `end`. Without them, everything."""
    rows = connection.execute(
        "SELECT starts_at, base_held, quote_held, growth FROM engine.pool_minute"
        " JOIN engine.instrument ON id = instrument_id"
        " WHERE name = %(name)s AND source = %(source)s"
        " AND (%(start)s::timestamptz IS NULL OR starts_at >= %(start)s)"
        " AND (%(end)s::timestamptz IS NULL OR starts_at < %(end)s) ORDER BY starts_at",
        {"name": details.pool.id, "source": details.source, "start": start, "end": end},
    ).fetchall()
    return [
        PoolMinute(
            pool=details.pool,
            source=details.source,
            starts_at=starts_at,
            base_held=base,
            quote_held=quote,
            growth=growth,
        )
        for starts_at, base, quote, growth in rows
    ]


def load_pools(connection: psycopg.Connection, days: int) -> list[StoredPool]:
    """Every pool, in the order of its pair and fee, with up to this many of its latest days."""
    rows = connection.execute(
        "SELECT instrument_id, name, source, base, base_name, quote, quote_name, exchange, type,"
        " fee FROM engine.pool JOIN engine.instrument ON id = instrument_id"
        " ORDER BY base_name, quote_name, fee, name, source"
    ).fetchall()
    return [_load(connection, number, days, *row) for number, *row in rows]


def _load(
    connection: psycopg.Connection,
    number: int,
    days: int,
    name: str,
    source: str,
    base: str,
    base_name: str,
    quote: str,
    quote_name: str,
    exchange: str,
    type_: str,
    fee: Decimal,
) -> StoredPool:
    pool, base_token, quote_token = parse_id(name), parse_id(base), parse_id(quote)
    assert isinstance(pool, Pool)  # noqa: S101
    assert isinstance(base_token, Token)  # noqa: S101
    assert isinstance(quote_token, Token)  # noqa: S101
    details = PoolDetails(
        pool=pool,
        source=source,
        base=base_token,
        base_name=base_name,
        quote=quote_token,
        quote_name=quote_name,
        exchange=exchange,
        type=type_,
        fee=fee,
    )
    ends = connection.execute(
        "SELECT min(starts_at), max(starts_at) FROM engine.price"
        " WHERE instrument_id = %s AND source = %s AND seconds = 60 AND kind = 'trade'",
        (number, source),
    ).fetchone()
    assert ends is not None  # noqa: S101
    first, last = ends
    found = connection.execute(
        "SELECT (starts_at AT TIME ZONE 'UTC')::date AS day,"
        " (array_agg(close ORDER BY starts_at DESC))[1],"
        " sum(volume * coalesce(average, close)), sum(trades)::bigint"
        " FROM engine.price"
        " WHERE instrument_id = %s AND source = %s AND seconds = 60 AND kind = 'trade'"
        " AND starts_at > %s::timestamptz - make_interval(days => %s)"
        " GROUP BY day ORDER BY day DESC LIMIT %s",
        (number, source, last, days + 1, days),
    ).fetchall()
    return StoredPool(details, first, last, tuple(PoolDay(*row) for row in reversed(found)))
