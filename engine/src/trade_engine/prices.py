"""One format for a price, whichever source it came from."""

import re
from dataclasses import dataclass, fields
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from enum import StrEnum

from trade_engine.instruments import Instrument

_SOURCE = re.compile(r"[a-z][a-z0-9_-]*")


class PriceError(ValueError):
    """A price is missing something, or its parts don't agree."""


def check_source(name: str) -> None:
    if not _SOURCE.fullmatch(name):
        raise PriceError(f"{name!r} isn't a valid source name.")


class PriceKind(StrEnum):
    TRADE = "trade"
    """Made from real trades."""
    QUOTE = "quote"
    """Real bid and ask prices."""
    INDICATIVE = "indicative"
    """A bid and ask that nobody promised to trade at."""
    CALCULATED = "calculated"
    """Worked out from something else, such as an option from its share's price."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Price:
    """The prices of one instrument over one short stretch of time, usually a minute.

    `starts_at` is when the stretch began. `known_at` is the first moment anyone could have
    seen the finished figures, so a trading rule must never use them before then.
    """

    instrument: Instrument
    source: str
    kind: PriceKind
    starts_at: datetime
    known_at: datetime
    seconds: int = 60
    open: Decimal | None = None
    high: Decimal | None = None
    low: Decimal | None = None
    close: Decimal | None = None
    volume: Decimal | None = None
    average: Decimal | None = None
    trades: int | None = None
    bid: Decimal | None = None
    ask: Decimal | None = None
    bid_size: Decimal | None = None
    ask_size: Decimal | None = None

    def __post_init__(self) -> None:
        check_source(self.source)
        self._check_times()
        self._check_amounts()

    def _check_times(self) -> None:
        for name in ("starts_at", "known_at"):
            moment: datetime = getattr(self, name)
            if moment.utcoffset() is None:
                raise PriceError(f"{name} has no time zone.")
            object.__setattr__(self, name, moment.astimezone(UTC))
        if self.seconds <= 0:
            raise PriceError("A price has to cover at least one second.")
        # A bar of a minute or more starts on a whole minute. This catches misread times.
        if self.starts_at.timestamp() % min(self.seconds, 60) != 0:
            raise PriceError(f"starts_at {self.starts_at} isn't on a whole minute or second.")
        if self.known_at < self.starts_at + timedelta(seconds=self.seconds):
            raise PriceError("known_at is before the price's own time has ended.")

    def _check_amounts(self) -> None:
        for field in fields(self):
            value = getattr(self, field.name)
            if isinstance(value, Decimal) and not (value.is_finite() and value >= 0):
                raise PriceError(f"{field.name} is {value}, which isn't a usable amount.")
        if self.trades is not None and self.trades < 0:
            raise PriceError("trades is below zero.")
        match (self.open, self.high, self.low, self.close):
            case (None, None, None, None):
                if self.kind is PriceKind.TRADE:
                    raise PriceError("A trade price needs an open, high, low and close.")
                if self.bid is None and self.ask is None:
                    raise PriceError("There is no price here at all.")
            case (Decimal() as first, Decimal() as high, Decimal() as low, Decimal() as last):
                if high < max(first, low, last) or low > min(first, last):
                    raise PriceError("The high and low don't contain the open and close.")
            case _:
                raise PriceError("Open, high, low and close come together or not at all.")
