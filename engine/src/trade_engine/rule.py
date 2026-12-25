"""What a trading rule looks like.

A rule is told about one finished minute at a time, with the levels known by then, and answers
with what it wants to do. It never sees which source the prices came from, or what carries out
its answer. Trade size, fees and safety limits aren't its business either.

The engine makes a new rule for every run, so a rule can remember earlier minutes on `self`.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from enum import StrEnum
from typing import ClassVar

from trade_engine.instruments import Instrument, OptionType
from trade_engine.levels import OPENING_RANGE, Levels


class Action(StrEnum):
    """What a rule wants to do now. A rule can only close what it opened, never bet on a fall."""

    BUY = "buy"
    SELL = "sell"
    """Close everything that's held."""
    WAIT = "wait"


@dataclass(frozen=True, slots=True)
class BuyOption:
    """Buys one call or put. Only for a rule with `trades_options = True`.

    A contract is only picked if it had already traded by then, so it's known to have existed.
    """

    type: OptionType
    days: int = 0
    """The fewest days until it expires, counting weekends. The first expiry that fits is used."""
    distance: Decimal = Decimal(0)
    """How far the strike should be from the share's price, in dollars. It's above the price for a
    call and below it for a put. Less than zero is the other way."""
    within: Decimal = Decimal(1)
    """How far the nearest strike can be from that. If none is this close, nothing is bought."""
    hold: bool = False
    """True keeps it when the session ends, and settles it if it's never sold. Otherwise the engine
    sells it before the end."""

    def __post_init__(self) -> None:
        if not isinstance(self.type, OptionType):
            raise ValueError("BuyOption needs OptionType.CALL or OptionType.PUT first.")
        if type(self.days) is not int or self.days < 0:
            raise ValueError("BuyOption's days have to be a whole number, zero or more.")
        for name in ("distance", "within"):
            amount: object = getattr(self, name)
            if not isinstance(amount, Decimal) or not amount.is_finite():
                raise ValueError(f"BuyOption's {name} has to be a Decimal, such as Decimal(2).")
        if self.within < 0:
            raise ValueError("BuyOption's within can't be below zero.")
        if type(self.hold) is not bool:
            raise ValueError("BuyOption's hold has to be True or False.")

    def __str__(self) -> str:
        kind = self.type.name.lower()
        return f"buy a {kind} ({self.days} days, {self.distance} away, hold {self.hold})"


type Answer = Action | BuyOption


@dataclass(frozen=True, slots=True, kw_only=True)
class Minute:
    """One finished minute of the main session, and what was known once it ended."""

    instrument: Instrument
    starts_at: datetime
    known_at: datetime
    """The moment the rule is deciding. Both times are in UTC."""
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: Decimal | None
    levels: Levels
    holding: bool
    """Whether an earlier BUY was filled and hasn't been closed."""


class Rule(ABC):
    opening_range: ClassVar[timedelta] = OPENING_RANGE
    """How long the opening range in `levels` lasts."""
    trades_options: ClassVar[bool] = False
    """True for a rule that watches a share and buys its options, with `BuyOption` and not BUY."""

    @abstractmethod
    def decide(self, minute: Minute) -> Answer:
        """What to do, now that this minute has ended."""
