"""Which options are chosen, and which days. Every price here is SYNTHETIC."""

from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from trade_engine.instruments import Option, OptionType, Share
from trade_engine.option_downloads import OptionChoice, _full_months, load_choice, nearest
from trade_engine.settings import SettingsError


def options(*strikes: str) -> list[Option]:
    return [
        Option(Share("SPY"), date(2028, 1, 21), Decimal(strike), type_)
        for type_ in OptionType
        for strike in strikes
    ]


def test_the_nearest_strikes_come_first_as_calls_and_puts() -> None:
    chosen = nearest(options("98", "99", "100", "101", "102.5"), Decimal("100.2"), 3)
    assert [(option.strike, option.type.value) for option in chosen] == [
        (Decimal(100), "C"),
        (Decimal(100), "P"),
        (Decimal(101), "C"),
        (Decimal(101), "P"),
        (Decimal(99), "C"),
        (Decimal(99), "P"),
    ]


def test_a_tie_always_goes_the_same_way() -> None:
    for listed in (options("99", "101"), options("101", "99")):
        assert {option.strike for option in nearest(listed, Decimal(100), 1)} == {Decimal(99)}


def test_fewer_strikes_than_wanted_gives_them_all() -> None:
    assert len(nearest(options("99", "101"), Decimal(100), 20)) == 4
    assert nearest([], Decimal(100), 20) == []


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
