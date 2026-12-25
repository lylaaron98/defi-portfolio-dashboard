"""When each market is open. Everything that needs to know asks here, so there's one answer.

A session is the main trading day. For US shares that's 09:30 to 16:00 in New York, or 13:00 on
an early close, without early and late trading. Crypto never closes, so its session is one whole
day in UTC.

US dates come from the New York Stock Exchange's published calendars, plus the days it closed at
short notice. A year that isn't listed is refused, because a guess could be wrong without anyone
noticing. https://www.nyse.com/trade/hours-calendars
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from functools import cache
from zoneinfo import ZoneInfo

from trade_engine.instruments import Coin, CryptoPair, Instrument, Pool, Share, Token

_NEW_YORK = ZoneInfo("America/New_York")
_OPENS = time(9, 30)
_CLOSES = time(16, 0)
_CLOSES_EARLY = time(13, 0)

# Month and day, for each year.
_US_CLOSED = {
    2024: "01-01 01-15 02-19 03-29 05-27 06-19 07-04 09-02 11-28 12-25",
    # 9 January 2025 was a national day of mourning.
    2025: "01-01 01-09 01-20 02-17 04-18 05-26 06-19 07-04 09-01 11-27 12-25",
    2026: "01-01 01-19 02-16 04-03 05-25 06-19 07-03 09-07 11-26 12-25",
    2027: "01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24",
    # 1 January 2028 is a Saturday, and the exchange doesn't move that holiday.
    2028: "01-17 02-21 04-14 05-29 06-19 07-04 09-04 11-23 12-25",
}
_US_CLOSES_EARLY = {
    2024: "07-03 11-29 12-24",
    2025: "07-03 11-28 12-24",
    2026: "11-27 12-24",
    2027: "11-26",
    2028: "07-03 11-24",
}


class MarketHoursError(ValueError):
    """The hours of this market, or for this year, aren't known."""


@dataclass(frozen=True, slots=True)
class Session:
    """One trading day, from `opens` up to but not including `closes`. Both are in UTC."""

    day: date
    """The date where the market is, or in UTC for crypto."""
    opens: datetime
    closes: datetime


def session_on(instrument: Instrument, day: date) -> Session | None:
    """The session on this date, or None if the market is shut all day."""
    return _crypto_session(day) if _never_closes(instrument) else _us_session(day)


def session_at(instrument: Instrument, moment: datetime) -> Session | None:
    """The session that's open at this moment, or None if the market is shut."""
    if moment.utcoffset() is None:
        raise MarketHoursError("The moment has no time zone.")
    zone = UTC if _never_closes(instrument) else _NEW_YORK
    session = session_on(instrument, moment.astimezone(zone).date())
    return session if session and session.opens <= moment < session.closes else None


def previous_session(instrument: Instrument, day: date) -> Session:
    """The last session before this date, however many days the market was shut for."""
    while True:
        day -= timedelta(days=1)
        if session := session_on(instrument, day):
            return session


def _never_closes(instrument: Instrument) -> bool:
    match instrument:
        case CryptoPair() | Coin() | Token() | Pool():
            return True
        case Share(market="US"):
            return False
        case _:
            raise MarketHoursError(f"The market hours for {instrument.id} aren't known.")


def _crypto_session(day: date) -> Session:
    opens = datetime.combine(day, time(), UTC)
    return Session(day, opens, opens + timedelta(days=1))


@cache
def _us_session(day: date) -> Session | None:
    if day.year not in _US_CLOSED:
        raise MarketHoursError(f"The US market's holidays for {day.year} aren't listed yet.")
    month_and_day = f"{day:%m-%d}"
    if day.weekday() >= 5 or month_and_day in _US_CLOSED[day.year].split():
        return None
    early = month_and_day in _US_CLOSES_EARLY[day.year].split()
    return Session(
        day,
        datetime.combine(day, _OPENS, _NEW_YORK).astimezone(UTC),
        datetime.combine(day, _CLOSES_EARLY if early else _CLOSES, _NEW_YORK).astimezone(UTC),
    )
