"""Keeps the most recent quarter of the dates apart, for one last check of a rule.

A rule that's changed until it does well on some dates has only been fitted to them. Dates it was
never tried on say more, but only the first few times, so every use of them is counted.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from enum import StrEnum

from trade_engine.instruments import Instrument
from trade_engine.market_hours import session_on
from trade_engine.simulator import SimulatorError

type Dates = tuple[date, date]
"""The first and last day, both included."""


class Part(StrEnum):
    PRACTICE = "practice"
    FINAL = "final"


@dataclass(frozen=True, slots=True)
class Split:
    practice: Dates
    final: Dates

    def of(self, part: Part) -> Dates:
        return self.final if part is Part.FINAL else self.practice


def split_dates(instrument: Instrument, first: date, last: date) -> Split:
    """A quarter of the sessions from `first` to `last` are kept apart, rounded up."""
    days = [
        day
        for number in range((last - first).days + 1)
        if session_on(instrument, day := first + timedelta(days=number))
    ]
    kept = -(-len(days) // 4)
    if len(days) - kept < 1:
        raise SimulatorError(
            f"There aren't enough days of {instrument.id} stored to keep some for a final check."
        )
    return Split((days[0], days[-kept - 1]), (days[-kept], days[-1]))
