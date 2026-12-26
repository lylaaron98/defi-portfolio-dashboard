"""Stored prices made ready to draw. SYNTHETIC prices only."""

from dataclasses import replace
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import psycopg
import pytest

from trade_engine.charts import (
    CANDLES,
    RANGES,
    Bar,
    Candles,
    Chart,
    DayClose,
    load_candles,
    load_chart,
)
from trade_engine.instruments import Share
from trade_engine.price_store import save_prices
from trade_engine.prices import Price, PriceKind

NEW_YORK = ZoneInfo("America/New_York")
QQQ = Share("QQQ")


def minute(local: str, close: int, source: str = "sample", share: Share = QQQ) -> Price:
    """A made-up minute that starts at a New York time and closes one above its open."""
    starts_at = datetime.fromisoformat(local).replace(tzinfo=NEW_YORK)
    return Price(
        instrument=share,
        source=source,
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + timedelta(minutes=1),
        open=Decimal(close - 1),
        high=Decimal(close + 2),
        low=Decimal(close - 3),
        close=Decimal(close),
    )


def chart(database: psycopg.Connection, range_: str) -> Chart:
    found = load_chart(database, QQQ, "sample", RANGES[range_])
    assert found is not None
    return found


def amounts(bar: Bar) -> list[int]:
    return [int(price) for price in (bar.open, bar.high, bar.low, bar.close)]


def times(found: Chart) -> list[str]:
    return [f"{bar.starts_at.astimezone(NEW_YORK):%m-%d %H:%M}" for bar in found.bars]


@pytest.fixture
def two_days(database: psycopg.Connection) -> psycopg.Connection:
    save_prices(
        database,
        [
            minute("2028-01-03 09:30", 100),
            minute("2028-01-03 09:34", 104),
            minute("2028-01-03 09:35", 95),
            minute("2028-01-03 15:59", 101),
            minute("2028-01-03 16:00", 150),
            minute("2028-01-04 04:00", 102),
            minute("2028-01-04 09:30", 103),
            minute("2028-01-04 15:59", 105),
            minute("2028-01-04 19:59", 106),
            minute("2028-01-04 20:00", 160),
            minute("2028-01-05 02:00", 170),
        ],
    )
    return database


def test_one_day_is_the_last_with_a_main_session(two_days: psycopg.Connection) -> None:
    # 20:00 belongs to the night session, and 5 January has nothing else yet.
    found = chart(two_days, "1d")
    assert times(found) == ["01-04 04:00", "01-04 09:30", "01-04 15:59", "01-04 19:59"]


def test_minutes_are_joined_without_losing_the_highest_or_lowest(
    two_days: psycopg.Connection,
) -> None:
    first, second, *_ = chart(two_days, "1w").bars
    assert amounts(first) == [99, 106, 97, 104]
    assert amounts(second) == [94, 97, 92, 95]


def test_a_day_ends_at_its_4_pm_price(two_days: psycopg.Connection) -> None:
    found = chart(two_days, "2y")
    assert [amounts(bar) for bar in found.bars] == [
        [99, 106, 92, 101],
        [102, 107, 100, 105],
    ]
    assert found.closes == (
        DayClose(date(2028, 1, 4), Decimal(105)),
        DayClose(date(2028, 1, 3), Decimal(101)),
    )


def test_a_range_leaves_out_what_is_older(database: psycopg.Connection) -> None:
    days = ("2027-01-04", "2027-12-06", "2028-01-04", "2028-01-05")
    save_prices(database, [minute(f"{day} 10:00", 100) for day in days])
    counts = {range_: len(chart(database, range_).bars) for range_ in RANGES}
    assert counts == {"1d": 1, "1w": 2, "1m": 3, "6m": 3, "1y": 3, "2y": 4}


def test_a_clock_change_keeps_the_session_at_the_same_new_york_time(
    database: psycopg.Connection,
) -> None:
    save_prices(database, [minute("2028-03-10 09:30", 100), minute("2028-03-13 09:30", 101)])
    assert times(chart(database, "1w")) == ["03-10 09:30", "03-13 09:30"]


def test_only_the_chosen_source_and_share_are_used(database: psycopg.Connection) -> None:
    save_prices(
        database,
        [
            minute("2028-01-04 10:00", 100),
            minute("2028-01-04 10:01", 500, source="other"),
            minute("2028-01-04 10:02", 600, share=Share("SPY")),
        ],
    )
    assert [bar.close for bar in chart(database, "1d").bars] == [100]
    assert load_chart(database, Share("IWM"), "sample", RANGES["1d"]) is None


def candles(database: psycopg.Connection, size: str, before: datetime | None = None) -> Candles:
    found = load_candles(database, QQQ, "sample", CANDLES[size], before)
    assert found is not None
    return found


def test_going_back_gives_every_candle_once(database: psycopg.Connection) -> None:
    days = ("2027-11-01", "2027-12-06", "2028-01-03", "2028-01-04")
    save_prices(
        database, [minute(f"{day} {at}", 100) for day in days for at in ("04:00", "10:00", "19:59")]
    )
    seen: list[Bar] = []
    before, more = None, True
    while more:
        found = candles(database, "1", before)
        seen = [*found.bars, *seen]
        before, more = found.bars[0].starts_at, found.more
    assert len(seen) == 12
    assert seen == sorted(set(seen), key=lambda bar: bar.starts_at)
    assert load_candles(database, QQQ, "sample", CANDLES["1"], before) is None


def test_candles_stop_before_the_time_asked_for(two_days: psycopg.Connection) -> None:
    found = candles(two_days, "1", datetime(2028, 1, 4, 9, 30, tzinfo=NEW_YORK))
    assert [f"{bar.starts_at.astimezone(NEW_YORK):%d %H:%M}" for bar in found.bars] == [
        "03 09:30",
        "03 09:34",
        "03 09:35",
        "03 15:59",
        "03 16:00",
    ]
    assert not found.more


def test_only_short_candles_include_early_and_late_trading(two_days: psycopg.Connection) -> None:
    counts = {size: len(candles(two_days, size).bars) for size in CANDLES}
    assert counts == {"1": 9, "5": 8, "30": 4, "day": 2}


def test_volume_is_added_up_unless_a_minute_leaves_it_out(database: psycopg.Connection) -> None:
    prices = [minute(f"2028-01-03 {at}", 100) for at in ("09:30", "09:31", "09:35", "09:36")]
    traded = [Decimal(7), Decimal(5), Decimal(3), None]
    save_prices(
        database, [replace(price, volume=each) for price, each in zip(prices, traded, strict=True)]
    )
    assert [bar.volume for bar in candles(database, "1").bars] == traded
    assert [bar.volume for bar in candles(database, "5").bars] == [12, None]
