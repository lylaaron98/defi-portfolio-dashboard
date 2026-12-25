"""The checks every made-up trade has to pass, whatever the trading rule asked for.

They're plain comparisons with the owner's limits in `account.toml`, and use no AI. A sale is never
refused, because it only closes what's held.
"""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from trade_engine.costs import Account, Side


@dataclass(frozen=True, slots=True)
class Refused:
    """A purchase the rule asked for that never became an order. Each reason is kept once a day."""

    decided_at: datetime
    reason: str


class SafetyGate:
    def __init__(self, account: Account) -> None:
        self.stopped_days: list[date] = []
        """The days the loss limit was reached."""
        self._account = account
        self._day: date | None = None
        self._value = account.starting_cash
        self._started_with = account.starting_cash

    @property
    def stopped(self) -> bool:
        """Whether trading is over for the day."""
        return bool(self.stopped_days) and self.stopped_days[-1] == self._day

    def update(self, day: date, value: Decimal) -> None:
        """What the whole account is worth now, with anything held at its last price.

        A day's loss counts from the end of the session before, so a fall overnight is part of it.
        """
        if day != self._day:
            self._day = day
            self._started_with = self._value
        self._value = value
        if not self.stopped and self._started_with - value >= self._account.daily_loss_limit:
            self.stopped_days.append(day)

    def problem(self, side: Side, worth: Decimal, cash: Decimal) -> str | None:
        """Why an order worth this much can't go ahead, or None if it can."""
        if side is Side.SELL:
            return None
        if self.stopped:
            return "The daily loss limit was reached."
        if worth > self._account.largest_trade:
            return "It's above the largest trade allowed."
        if worth > cash:
            return "There isn't enough money for it."
        return None
