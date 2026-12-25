"""Which options are chosen, and which days. Every price here is SYNTHETIC."""

from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from hypothesis import given
from hypothesis import strategies as st

from trade_engine.instruments import Option, OptionType, Share
from trade_engine.option_downloads import (
    Opening,
    OptionChoice,
    _full_months,
    choose,
    load_choice,
)
from trade_engine.settings import SettingsError


def options(*strikes: str) -> list[Option]:
    return [
        Option(Share("SPY"), date(2028, 1, 21), Decimal(strike), type_)
        for type_ in OptionType
        for strike in strikes
    ]


def openings(*prices: str) -> list[Opening]:
    """One a day, from 17 January."""
    return [
        Opening(datetime(2028, 1, 17 + day, 5, tzinfo=UTC), Decimal(price))
        for day, price in enumerate(prices)
    ]


def strikes_by_day(chosen: dict[Option, datetime]) -> dict[int, set[Decimal]]:
    found: dict[int, set[Decimal]] = {}
    for option, start in chosen.items():
        found.setdefault(start.day, set()).add(option.strike)
    return found


def test_the_nearest_strikes_are_taken_as_calls_and_puts() -> None:
    chosen = choose(options("98", "99", "100", "101", "102.5"), openings("100.2"), 3)
    assert {(option.strike, option.type) for option in chosen} == {
        (Decimal(strike), type_) for strike in (99, 100, 101) for type_ in OptionType
    }


def test_each_day_adds_its_own_strikes_from_that_day_on() -> None:
    listed = options(*map(str, range(90, 111)))
    chosen = choose(listed, openings("100.2", "104.9", "100.1"), 3)
    assert strikes_by_day(chosen) == {
        17: {Decimal(99), Decimal(100), Decimal(101)},
        18: {Decimal(104), Decimal(105), Decimal(106)},
    }
    assert [start.day for start in chosen.values()] == sorted([17] * 6 + [18] * 6)


@given(st.lists(st.integers(9000, 11000), min_size=2, max_size=5), st.integers(1, 20))
def test_what_happens_later_never_changes_what_a_day_has(cents: list[int], strikes: int) -> None:
    listed = options(*map(str, range(70, 131)))
    days = openings(*(str(Decimal(price) / 100) for price in cents))
    everything = choose(listed, days, strikes)
    for count in range(1, len(days) + 1):
        known = choose(listed, days[:count], strikes)
        last = days[count - 1].starts_at
        assert known == {option: start for option, start in everything.items() if start <= last}


def test_a_tie_always_goes_the_same_way() -> None:
    for listed in (options("99", "101"), options("101", "99")):
        assert {option.strike for option in choose(listed, openings("100"), 1)} == {Decimal(99)}


def test_fewer_strikes_than_wanted_gives_them_all() -> None:
    assert len(choose(options("99", "101"), openings("100"), 20)) == 4
    assert choose([], openings("100"), 20) == {}


@pytest.mark.parametrize(
    ("now", "months", "expected"),
    [
        (datetime(2028, 3, 15, tzinfo=UTC), 1, (date(2028, 2, 1), date(2028, 3, 1))),
        (datetime(2028, 1, 1, 12, tzinfo=UTC), 1, (date(2027, 12, 1), date(2028, 1, 1))),
        (datetime(2028, 3, 15, tzinfo=UTC), 24, (date(2026, 3, 1), date(2028, 3, 1))),
        # It's still February in New York.
        (datetime(2028, 3, 1, 2, tzinfo=UTC), 1, (date(2028, 1, 1), date(2028, 2, 1))),
    ],
)
def test_only_full_months_count(now: datetime, months: int, expected: tuple[date, date]) -> None:
    assert _full_months(now, months) == expected


def test_the_settings_change_the_choice() -> None:
    assert load_choice({"OPTION_MONTHS": ""}) == OptionChoice(strikes=20, sessions=5, months=1)
    env = {"OPTION_STRIKES": "4", "OPTION_SESSIONS": "2", "OPTION_MONTHS": "24"}
    assert load_choice(env) == OptionChoice(strikes=4, sessions=2, months=24)


@pytest.mark.parametrize("value", ["0", "-1", "2.5", "many", "1001", "²"])
def test_a_setting_that_is_not_a_whole_number_is_refused(value: str) -> None:
    with pytest.raises(SettingsError, match="OPTION_STRIKES"):
        load_choice({"OPTION_STRIKES": value})
