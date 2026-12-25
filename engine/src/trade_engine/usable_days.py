"""Picks the stored prices a test may use: whole main sessions, on days with nothing wrong."""

from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from trade_engine.data_check import DayReport
from trade_engine.prices import Price


@dataclass(frozen=True, slots=True)
class LeftOut:
    day: date
    opens: datetime
    reason: str


class UsableDays:
    """Goes through the days once, oldest first. `used` and `left_out` fill up on the way.

    A day that's left out also leaves the next one without the previous day's levels.
    """

    def __init__(self, days: Iterable[tuple[DayReport, Sequence[Price]]]) -> None:
        self.used: list[date] = []
        self.left_out: list[LeftOut] = []
        self._days = days

    def __iter__(self) -> Iterator[Price]:
        for report, prices in self._days:
            session = report.session
            if session is None:
                continue
            if report.skip:
                self.left_out.append(
                    LeftOut(report.day, session.opens, "The data check found a gap or mistake.")
                )
                continue
            main = [price for price in prices if session.opens <= price.starts_at < session.closes]
            # The download can begin or end in the middle of a day.
            whole = main and (
                main[0].starts_at == session.opens
                and main[-1].starts_at + timedelta(seconds=main[-1].seconds) == session.closes
            )
            if not whole:
                self.left_out.append(
                    LeftOut(report.day, session.opens, "The whole session isn't stored.")
                )
                continue
            self.used.append(report.day)
            yield from main
