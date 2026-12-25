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

from trade_engine.instruments import Instrument
from trade_engine.levels import OPENING_RANGE, Levels


class Action(StrEnum):
    """What a rule wants to do now. A rule can only close what it opened, never bet on a fall."""

    BUY = "buy"
    SELL = "sell"
    """Close everything that's held."""
    WAIT = "wait"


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

    @abstractmethod
    def decide(self, minute: Minute) -> Action:
        """What to do, now that this minute has ended."""
