"""VWAP, the previous day's high, low and close, and the opening range.

Prices go in one at a time, in the order they became known. After each one, `LevelTracker` gives
the levels as they stood at that moment. It never holds a later price, so it can't use one.

Only the main session counts, as `market_hours` defines it. Early and late trading is left out. A
missing minute can't be seen from here, so levels from a day with gaps are only as good as its
prices. Start at least one full session early, or the first day's previous levels will be missing
or cut short.
"""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal

from trade_engine.market_hours import Session, previous_session, session_at
from trade_engine.prices import Price, PriceKind

OPENING_RANGE = timedelta(minutes=30)


class LevelsError(ValueError):
    """These prices can't be turned into levels."""


@dataclass(frozen=True, slots=True)
class DayLevels:
    """A finished session. `close` is its last trade, which can differ from the official close."""

    high: Decimal
    low: Decimal
    close: Decimal


@dataclass(frozen=True, slots=True)
class OpeningRange:
    high: Decimal
    low: Decimal


@dataclass(frozen=True, slots=True, kw_only=True)
class Levels:
    """What was known at `known_at`. A level that wasn't known yet is None."""

    session: Session
    known_at: datetime
    vwap: Decimal | None
    """The average price paid since the session opened, weighted by how much traded."""
    previous: DayLevels | None
    """The session before. None if it has no prices, and an older one never stands in."""
    opening_range: OpeningRange | None
    """The high and low of the first minutes. None until those minutes are over."""


@dataclass(slots=True)
class _Day:
    """One session so far."""

    session: Session
    previous: DayLevels | None
    high: Decimal
    low: Decimal
    close: Decimal
    opening: OpeningRange | None = None
    paid: Decimal = Decimal(0)
    volume: Decimal | None = Decimal(0)
    """None once any minute didn't say how much traded, as the average would then be wrong."""


class LevelTracker:
    """Works out the levels for one instrument from one source."""

    def __init__(self, opening_range: timedelta = OPENING_RANGE) -> None:
        if opening_range <= timedelta(0):
            raise LevelsError("The opening range has to last some time.")
        self._opening_range = opening_range
        self._last: Price | None = None
        self._day: _Day | None = None

    def add(self, price: Price) -> Levels | None:
        """The levels once this price is known, or None if it's outside the main session."""
        self._check(price)
        session = self._session_of(price)
        self._last = price
        if session is None:
            return None
        day = self._add_to_day(session, price)
        opening_ends = session.opens + self._opening_range
        return Levels(
            session=session,
            known_at=price.known_at,
            vwap=day.paid / day.volume if day.volume else None,
            previous=day.previous,
            opening_range=day.opening if price.known_at >= opening_ends else None,
        )

    def _check(self, price: Price) -> None:
        if price.kind is not PriceKind.TRADE:
            raise LevelsError("Levels are worked out from real trades only.")
        if self._opening_range % timedelta(seconds=price.seconds):
            raise LevelsError(f"The opening range isn't a whole number of {price.seconds}s prices.")
        last = self._last
        if last is None:
            return
        if (price.instrument, price.source, price.seconds) != (
            last.instrument,
            last.source,
            last.seconds,
        ):
            raise LevelsError("One set of levels needs one instrument, source and length of price.")
        if price.starts_at < _ends_at(last) or price.known_at < last.known_at:
            raise LevelsError(f"The price at {price.starts_at} is out of order.")

    def _session_of(self, price: Price) -> Session | None:
        first = self._open_session(price, price.starts_at)
        last = self._open_session(price, _ends_at(price) - timedelta(microseconds=1))
        if first != last:
            raise LevelsError(f"The price at {price.starts_at} is only partly in the session.")
        return first

    def _open_session(self, price: Price, moment: datetime) -> Session | None:
        # Nearly every price is in the same session as the one before.
        if self._day and self._day.session.opens <= moment < self._day.session.closes:
            return self._day.session
        return session_at(price.instrument, moment)

    def _add_to_day(self, session: Session, price: Price) -> _Day:
        high, low, close = _amounts(price)
        day = self._day
        if day is None or day.session != session:
            day = _Day(session, self._finished_before(session, price), high, low, close)
            self._day = day
        day.high = max(day.high, high)
        day.low = min(day.low, low)
        day.close = close
        if price.starts_at < session.opens + self._opening_range:
            day.opening = OpeningRange(day.high, day.low)
        if price.volume is None:
            day.volume = None
        elif day.volume is not None:
            # The source's own average is the best figure. One outside the minute's high and low
            # seems to include trades that they leave out, so the middle stands in for it.
            average = price.average
            if average is None or not low <= average <= high:
                average = (high + low + close) / 3
            day.paid += average * price.volume
            day.volume += price.volume
        return day

    def _finished_before(self, session: Session, price: Price) -> DayLevels | None:
        day = self._day
        if day is None or day.session != previous_session(price.instrument, session.day):
            return None
        return DayLevels(day.high, day.low, day.close)


def levels(prices: Iterable[Price], opening_range: timedelta = OPENING_RANGE) -> Iterator[Levels]:
    """The levels after each price in the main session, in the order the prices became known."""
    tracker = LevelTracker(opening_range)
    for price in prices:
        if found := tracker.add(price):
            yield found


def _ends_at(price: Price) -> datetime:
    return price.starts_at + timedelta(seconds=price.seconds)


def _amounts(price: Price) -> tuple[Decimal, Decimal, Decimal]:
    if price.high is None or price.low is None or price.close is None:
        raise LevelsError("A trade price needs a high, low and close.")
    return price.high, price.low, price.close
