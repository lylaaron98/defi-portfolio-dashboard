"""When each market is open. The dates are the New York Stock Exchange's own."""

from datetime import UTC, date, datetime, timedelta, timezone
from decimal import Decimal

import pytest

from trade_engine.instruments import Coin, CryptoPair, Instrument, Option, OptionType, Share
from trade_engine.market_hours import (
    MarketHoursError,
    Session,
    all_hours,
    closes_early,
    previous_session,
    session_at,
    session_on,
)

QQQ = Share("QQQ")
ABROAD = Share("ABC", "SG")
ETH = CryptoPair("ETH", "USDT")


def hours(day: str) -> str | None:
    session = session_on(QQQ, date.fromisoformat(day))
    return f"{session.opens:%H:%M} to {session.closes:%H:%M}" if session else None


@pytest.mark.parametrize(
    ("day", "in_utc"),
    [
        ("2026-01-05", "14:30 to 21:00"),
        ("2026-07-06", "13:30 to 20:00"),
        # The US clocks change on the Sunday between each pair.
        ("2026-03-06", "14:30 to 21:00"),
        ("2026-03-09", "13:30 to 20:00"),
        ("2026-10-30", "13:30 to 20:00"),
        ("2026-11-02", "14:30 to 21:00"),
        # Early closes.
        ("2025-07-03", "13:30 to 17:00"),
        ("2026-11-27", "14:30 to 18:00"),
        ("2026-12-24", "14:30 to 18:00"),
    ],
)
def test_us_sessions(day: str, in_utc: str) -> None:
    assert hours(day) == in_utc


@pytest.mark.parametrize(
    "day",
    ["2026-01-03", "2026-01-04", "2025-01-09", "2026-04-03", "2026-07-03", "2027-12-24"],
)
def test_us_days_without_a_session(day: str) -> None:
    assert hours(day) is None


@pytest.mark.parametrize(
    ("year", "sessions", "early"),
    [(2024, 252, 3), (2025, 250, 3), (2026, 251, 2), (2027, 251, 1), (2028, 251, 2)],
)
def test_every_year_has_the_right_number_of_sessions(year: int, sessions: int, early: int) -> None:
    # Weekdays in the year, less the full closings. A mistyped date changes one of these counts.
    days = [date(year, 1, 1) + timedelta(days=n) for n in range(366)]
    found = [s for day in days if day.year == year and (s := session_on(QQQ, day))]
    assert len(found) == sessions
    assert sum(s.closes - s.opens == timedelta(hours=3, minutes=30) for s in found) == early


def test_a_year_without_a_list_is_refused() -> None:
    with pytest.raises(MarketHoursError, match="2029"):
        session_on(QQQ, date(2029, 1, 2))


@pytest.mark.parametrize("instrument", [ETH, Coin(1)])
def test_crypto_is_open_all_day_every_day(instrument: Instrument) -> None:
    christmas = date(2040, 12, 25)
    midnight = datetime(2040, 12, 25, tzinfo=UTC)
    session = Session(christmas, midnight, midnight + timedelta(days=1))
    assert session_on(instrument, christmas) == session
    assert session_at(instrument, midnight - timedelta(seconds=1)) != session


def test_a_session_holds_its_opening_moment_but_not_its_closing_one() -> None:
    session = session_on(QQQ, date(2026, 1, 5))
    assert session is not None
    moment = timedelta(microseconds=1)
    assert session_at(QQQ, session.opens - moment) is None
    assert session_at(QQQ, session.opens) == session
    assert session_at(QQQ, session.closes - moment) == session
    assert session_at(QQQ, session.closes) is None


def test_the_day_is_the_markets_own_wherever_the_moment_was_written() -> None:
    singapore = timezone(timedelta(hours=8))
    session = session_at(QQQ, datetime(2026, 1, 6, 2, 0, tzinfo=singapore))
    assert session is not None
    assert session.day == date(2026, 1, 5)
    with pytest.raises(MarketHoursError, match="time zone"):
        session_at(QQQ, datetime(2026, 1, 5, 15, 0))  # noqa: DTZ001


@pytest.mark.parametrize(
    ("day", "before"),
    [
        ("2026-01-06", "2026-01-05"),
        ("2026-01-05", "2026-01-02"),
        ("2026-04-06", "2026-04-02"),
        ("2026-01-02", "2025-12-31"),
    ],
)
def test_the_session_before_skips_weekends_and_holidays(day: str, before: str) -> None:
    assert previous_session(QQQ, date.fromisoformat(day)).day == date.fromisoformat(before)


@pytest.mark.parametrize(
    "instrument",
    [ABROAD, Option(ABROAD, date(2026, 1, 5), Decimal(100), OptionType.CALL)],
)
def test_a_market_without_known_hours_is_refused(instrument: Instrument) -> None:
    with pytest.raises(MarketHoursError, match="aren't known"):
        session_on(instrument, date(2026, 1, 5))


def around(instrument: Instrument, day: str) -> list[str]:
    session = session_on(instrument, date.fromisoformat(day))
    assert session is not None
    return [f"{start:%d %H:%M} to {end:%d %H:%M}" for start, end in all_hours(instrument, session)]


@pytest.mark.parametrize(
    ("day", "in_utc"),
    [
        ("2026-01-05", "05 09:00 to 06 01:00"),
        ("2026-07-06", "06 08:00 to 07 00:00"),
        # Late trading ends sooner on an early close.
        ("2026-11-27", "27 09:00 to 27 22:00"),
        # Overnight trading began on the evening of Sunday 6 December.
        ("2026-12-04", "04 09:00 to 05 01:00"),
        ("2026-12-07", "07 02:00 to 08 01:00"),
        ("2026-12-24", "24 02:00 to 24 22:00"),
    ],
)
def test_shares_trade_around_the_main_session(day: str, in_utc: str) -> None:
    assert around(QQQ, day) == [in_utc]


@pytest.mark.parametrize(
    ("symbol", "day", "in_utc"),
    [
        ("QQQ", "2026-01-05", ["05 14:30 to 05 21:15"]),
        ("AAPL", "2026-01-05", ["05 14:30 to 05 21:00"]),
        ("QQQ", "2025-11-28", ["28 14:30 to 28 18:15"]),
        ("QQQ", "2026-10-19", ["19 11:30 to 19 13:25", "19 13:30 to 19 20:15"]),
    ],
)
def test_some_options_trade_later_than_their_share(
    symbol: str, day: str, in_utc: list[str]
) -> None:
    option = Option(Share(symbol), date(2028, 1, 21), Decimal(100), OptionType.CALL)
    assert around(option, day) == in_utc


def test_an_early_close_is_only_for_markets_that_close() -> None:
    for instrument, day, early in (
        (QQQ, "2026-11-27", True),
        (QQQ, "2026-11-25", False),
        (ETH, "2026-11-27", False),
    ):
        session = session_on(instrument, date.fromisoformat(day))
        assert session is not None
        assert closes_early(instrument, session) == early
