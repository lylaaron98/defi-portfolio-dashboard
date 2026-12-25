"""VWAP and price levels, against small examples worked out by hand. SYNTHETIC prices only."""

from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from hypothesis import given
from hypothesis import strategies as st

from trade_engine.adapters.sample import SampleSource
from trade_engine.instruments import CryptoPair, Instrument, Share
from trade_engine.levels import DayLevels, Levels, LevelsError, LevelTracker, OpeningRange, levels
from trade_engine.prices import Price, PriceKind

NEW_YORK = ZoneInfo("America/New_York")
QQQ = Share("QQQ")
MINUTE = timedelta(minutes=1)
TWO_MINUTES = timedelta(minutes=2)


def bar(
    local: str,
    high: int,
    low: int,
    close: int,
    volume: int | None = 100,
    average: str | None = None,
    instrument: Instrument = QQQ,
) -> Price:
    """A made-up minute that starts at a New York time."""
    starts_at = datetime.fromisoformat(local).replace(tzinfo=NEW_YORK)
    return Price(
        instrument=instrument,
        source="sample",
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + MINUTE,
        open=Decimal(close),
        high=Decimal(high),
        low=Decimal(low),
        close=Decimal(close),
        volume=None if volume is None else Decimal(volume),
        average=None if average is None else Decimal(average),
    )


def last(prices: Sequence[Price], opening_range: timedelta = TWO_MINUTES) -> Levels:
    return list(levels(prices, opening_range))[-1]


# Worked out by hand:
#   minute   average   volume   paid so far          volume so far   VWAP
#   09:30    100       200      20,000               200             100
#   09:31    103       100      20,000 + 10,300      300             101
#   09:32    98        300      30,300 + 29,400      600             99.5
MORNING = [
    bar("2026-01-05 09:30", 102, 99, 101, 200, "100"),
    bar("2026-01-05 09:31", 105, 101, 104, 100, "103"),
    bar("2026-01-05 09:32", 99, 96, 97, 300, "98"),
]


def test_vwap_matches_the_example_worked_out_by_hand() -> None:
    found = [level.vwap for level in levels(MORNING)]
    assert found == [Decimal(100), Decimal(101), Decimal("99.5")]


def test_without_the_sources_average_the_high_low_and_close_stand_in() -> None:
    # (106 + 100 + 103) / 3 = 103, and (100 + 94 + 97) / 3 = 97.
    # (103 x 100 + 97 x 200) / 300 = 99.
    prices = [
        bar("2026-01-05 09:30", 106, 100, 103, 100),
        bar("2026-01-05 09:31", 100, 94, 97, 200),
    ]
    assert last(prices).vwap == 99


def test_an_average_outside_the_minutes_high_and_low_is_not_used() -> None:
    # The high, low and close give (106 + 100 + 103) / 3 = 103. An average on the edge still counts.
    def vwap(average: str) -> Decimal | None:
        return last([bar("2026-01-05 09:30", 106, 100, 103, 100, average)]).vwap

    averages = ["99.99", "100", "106", "106.01"]
    assert [vwap(average) for average in averages] == [103, 100, 106, 103]


def test_vwap_is_unknown_without_volume() -> None:
    silent = bar("2026-01-05 09:30", 102, 99, 101, 0)
    assert last([silent]).vwap is None
    assert last([silent, bar("2026-01-05 09:31", 105, 101, 104, 100, "103")]).vwap == 103
    # One minute that doesn't say how much traded makes the rest of the day's average wrong.
    unsaid = bar("2026-01-05 09:33", 102, 99, 101, None)
    later = bar("2026-01-05 09:34", 102, 99, 101, 100)
    next_day = bar("2026-01-06 09:30", 102, 99, 101, 100, "100")
    found = [level.vwap for level in levels([*MORNING, unsaid, later, next_day])]
    assert found[2:] == [Decimal("99.5"), None, None, Decimal(100)]


def test_the_opening_range_is_unknown_until_its_minutes_are_over() -> None:
    found = [level.opening_range for level in levels(MORNING, TWO_MINUTES)]
    whole = OpeningRange(high=Decimal(105), low=Decimal(99))
    # The 09:31 minute is finished at 09:32, so the range is known then. 96 comes too late for it.
    assert found == [None, whole, whole]


def test_an_opening_range_with_missing_minutes_uses_the_ones_there_are() -> None:
    first, _, third = MORNING
    assert last([first]).opening_range is None
    assert last([first, third]).opening_range == OpeningRange(Decimal(102), Decimal(99))
    assert last([third]).opening_range is None


def test_the_opening_range_is_usually_30_minutes() -> None:
    prices = [bar(f"2026-01-05 09:{minute}", minute, 1, 2) for minute in range(30, 60)]
    found = [level.opening_range for level in levels(prices)]
    assert found == [None] * 29 + [OpeningRange(Decimal(59), Decimal(1))]


def test_the_previous_day_matches_the_example_worked_out_by_hand() -> None:
    # Early and late trading reach 500 and 1, and neither counts.
    friday = [
        bar("2026-01-02 09:29", 500, 1, 50),
        bar("2026-01-02 09:30", 102, 99, 101),
        bar("2026-01-02 12:00", 110, 100, 105),
        bar("2026-01-02 15:59", 104, 95, 103),
        bar("2026-01-02 16:00", 500, 1, 50),
    ]
    monday = [bar("2026-01-05 09:00", 500, 1, 50), *MORNING]
    found = list(levels([*friday, *monday], TWO_MINUTES))
    before = DayLevels(high=Decimal(110), low=Decimal(95), close=Decimal(103))
    assert [level.previous for level in found] == [None] * 3 + [before] * 3
    # The new day starts afresh.
    assert found[3].vwap == 100
    assert found[3].opening_range is None


def test_an_early_close_ends_the_day_at_1_pm() -> None:
    prices = [
        bar("2026-11-27 12:59", 102, 99, 101),
        bar("2026-11-27 13:00", 500, 1, 50),
        bar("2026-11-30 09:30", 105, 101, 104),
    ]
    assert last(prices).previous == DayLevels(Decimal(102), Decimal(99), Decimal(101))


def test_an_older_day_never_stands_in_for_a_missing_one() -> None:
    prices = [bar("2026-01-05 15:59", 102, 99, 101), bar("2026-01-07 09:30", 105, 101, 104)]
    assert last(prices).previous is None


def test_crypto_starts_a_new_day_at_midnight_utc() -> None:
    eth = CryptoPair("ETH", "USDT")
    prices = [
        bar("2026-01-03 18:59", 102, 99, 101, 100, "100", eth),
        bar("2026-01-03 19:00", 105, 101, 104, 100, "103", eth),
    ]
    found = last(prices)
    assert found.previous == DayLevels(Decimal(102), Decimal(99), Decimal(101))
    assert found.vwap == 103


def test_prices_that_dont_belong_together_are_refused() -> None:
    first, second, _ = MORNING
    late = replace(first, known_at=first.known_at + timedelta(hours=1))
    for pair in (
        [second, first],
        [first, first],
        [late, second],
        [first, replace(second, instrument=Share("SPY"))],
        [first, replace(second, source="other")],
        [first, replace(second, seconds=30)],
    ):
        with pytest.raises(LevelsError):
            list(levels(pair))


def test_only_trades_that_fit_the_session_and_opening_range_are_used() -> None:
    quote = replace(MORNING[0], kind=PriceKind.QUOTE)
    hour = bar("2026-01-05 09:00", 102, 99, 101)
    across_the_open = replace(hour, seconds=3600, known_at=hour.starts_at + timedelta(hours=1))
    with pytest.raises(LevelsError, match="real trades"):
        LevelTracker().add(quote)
    with pytest.raises(LevelsError, match="partly in the session"):
        LevelTracker(timedelta(hours=1)).add(across_the_open)
    with pytest.raises(LevelsError, match="whole number"):
        LevelTracker(timedelta(seconds=90)).add(MORNING[0])
    with pytest.raises(LevelsError, match="last some time"):
        LevelTracker(timedelta(0))


_FIRST = datetime(2026, 1, 2, 15, 50, tzinfo=NEW_YORK)

# Minutes around a Friday's close and the next Monday's open, some of them missing.
_minutes = st.sets(st.integers(0, 20) | st.integers(3930, 3990), min_size=2, max_size=40).map(
    sorted
)
_amounts = st.tuples(
    st.integers(1, 500), st.integers(1, 500), st.none() | st.integers(0, 1000), st.booleans()
)


@st.composite
def _histories(draw: st.DrawFn, minutes: Sequence[int]) -> list[Price]:
    prices = []
    for minute in minutes:
        one, other, volume, has_average = draw(_amounts)
        starts = f"{_FIRST + timedelta(minutes=minute):%Y-%m-%d %H:%M}"
        average = str(one) if has_average else None
        prices.append(bar(starts, max(one, other), min(one, other), one, volume, average))
    return prices


@given(st.data())
def test_changing_later_prices_never_changes_an_earlier_value(data: st.DataObject) -> None:
    minutes = data.draw(_minutes)
    prices = data.draw(_histories(minutes))
    changed = data.draw(_histories(minutes))
    cut = data.draw(st.integers(1, len(prices) - 1))

    def known_by_then(history: Sequence[Price]) -> list[Levels]:
        moment = prices[cut - 1].known_at
        return [level for level in levels(history, TWO_MINUTES) if level.known_at <= moment]

    expected = list(levels(prices[:cut], TWO_MINUTES))
    assert known_by_then(prices) == expected
    assert known_by_then([*prices[:cut], *changed[cut:]]) == expected


def test_every_sample_price_has_levels_known_when_it_was() -> None:
    source = SampleSource()
    spy = Share("SPY")
    originals = source.fetch(spy, *source.available(datetime.now(NEW_YORK)))
    prices = [price for original in originals for price in source.read(original)]
    found = list(levels(prices))
    assert [level.known_at for level in found] == [price.known_at for price in prices]
    assert len({level.previous for level in found}) == 3
