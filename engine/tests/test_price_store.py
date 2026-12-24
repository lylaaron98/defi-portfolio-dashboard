"""SYNTHETIC prices only."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import psycopg
import pytest

from trade_engine.instruments import Instrument, Option, OptionType, Pool, Share
from trade_engine.price_store import Saved, load_prices, save_prices
from trade_engine.prices import Price, PriceError, PriceKind

SPY = Share("SPY")
START = datetime(2028, 1, 3, 14, 30, tzinfo=UTC)
DAY = timedelta(days=1)


def price(minute: int = 0, close: str = "11", source: str = "sample") -> Price:
    starts_at = START + timedelta(minutes=minute)
    return Price(
        instrument=SPY,
        source=source,
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + timedelta(minutes=1),
        open=Decimal("10"),
        high=Decimal("12"),
        low=Decimal("9"),
        close=Decimal(close),
        volume=Decimal("1500"),
        average=Decimal("10.4321"),
        trades=42,
    )


def stored(database: psycopg.Connection, source: str = "sample") -> list[Price]:
    return load_prices(database, SPY, source=source, start=START, end=START + DAY)


def count(database: psycopg.Connection) -> int:
    row = database.execute("SELECT count(*) FROM engine.price").fetchone()
    assert row is not None
    return int(row[0])


def test_prices_come_back_exactly_as_saved(database: psycopg.Connection) -> None:
    prices = [price(0), price(1), price(3)]
    assert save_prices(database, reversed(prices)) == Saved(added=3, changed=0)
    assert stored(database) == prices


def test_saving_the_same_price_twice_leaves_one_row(database: psycopg.Connection) -> None:
    save_prices(database, [price()])
    assert save_prices(database, [price()]) == Saved(added=0, changed=0)
    assert count(database) == 1


def test_a_price_repeated_in_one_download_is_saved_once(database: psycopg.Connection) -> None:
    assert save_prices(database, [price(), price()]) == Saved(added=1, changed=0)


def test_a_corrected_price_replaces_the_old_one(database: psycopg.Connection) -> None:
    save_prices(database, [price(0), price(1)])
    corrected = price(1, close="11.5")
    assert save_prices(database, [price(0), corrected]) == Saved(added=0, changed=1)
    assert stored(database) == [price(0), corrected]


def test_two_answers_for_one_minute_in_one_download_are_refused(
    database: psycopg.Connection,
) -> None:
    with pytest.raises(PriceError, match="two different prices"):
        save_prices(database, [price(close="11"), price(close="11.5")])


def test_two_sources_sit_side_by_side(database: psycopg.Connection) -> None:
    first, second = price(source="sample"), price(close="11.02", source="other")
    save_prices(database, [first, second])
    assert stored(database, "sample") == [first]
    assert stored(database, "other") == [second]


def test_kinds_and_lengths_sit_side_by_side(database: psycopg.Connection) -> None:
    trade = price()
    quote = Price(
        instrument=SPY,
        source="sample",
        kind=PriceKind.QUOTE,
        starts_at=trade.starts_at,
        known_at=trade.known_at,
        bid=Decimal("10.99"),
        ask=Decimal("11.01"),
    )
    hour = replace(trade, seconds=3600, known_at=START + timedelta(hours=1))
    assert save_prices(database, [trade, quote, hour]) == Saved(added=3, changed=0)
    assert stored(database) == [trade]


def test_every_kind_of_instrument_can_be_saved(database: psycopg.Connection) -> None:
    others: list[Instrument] = [
        Option(SPY, datetime(2028, 1, 21, tzinfo=UTC).date(), Decimal(750), OptionType.CALL),
        Pool(1, "0x" + "ab" * 20),
    ]
    save_prices(database, [replace(price(), instrument=other) for other in others])
    for other in others:
        found = load_prices(database, other, source="sample", start=START, end=START + DAY)
        assert found == [replace(price(), instrument=other)]


def test_very_small_token_prices_keep_every_digit(database: psycopg.Connection) -> None:
    tiny = Decimal("0.000000000000012345678901234567")
    small = replace(price(), open=tiny, high=tiny, low=tiny, close=tiny)
    save_prices(database, [small])
    assert stored(database) == [small]


def test_the_end_time_is_not_included(database: psycopg.Connection) -> None:
    save_prices(database, [price(0), price(1)])
    end = START + timedelta(minutes=1)
    assert load_prices(database, SPY, source="sample", start=START, end=end) == [price(0)]


def test_asking_without_a_time_zone_is_refused(database: psycopg.Connection) -> None:
    with pytest.raises(PriceError, match="time zone"):
        load_prices(database, SPY, source="sample", start=START.replace(tzinfo=None), end=START)


@pytest.mark.parametrize(
    ("change", "rule"),
    [
        ("known_at = starts_at", "known_only_after_it_ends"),
        ("high = 1", "high_and_low_hold_the_rest"),
        ("close = NULL", "open_high_low_close_together"),
        ("volume = 'NaN'", "amount_check"),
        ("source = ''", "source_name_check"),
        ("source = NULL", "not-null"),
    ],
)
def test_the_database_refuses_bad_prices_too(
    database: psycopg.Connection, change: str, rule: str
) -> None:
    # The engine checks first. This covers anything else that writes to the table.
    save_prices(database, [price()])
    with pytest.raises(psycopg.errors.IntegrityError, match=rule):
        database.execute(f"UPDATE engine.price SET {change}".encode())  # noqa: S608
