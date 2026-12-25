"""Tests a trading rule on past share prices, with any simulator. Nothing is ever sent to a broker.

A `Simulator` keeps the account and carries out orders. Everything that decides is in `Trader`, so
it's the same whichever simulator is used: the rule, the trade size, the safety gate, and which
minute an order fills in. Each trade is worked out on both sides, and they have to agree to the
cent.
"""

import hashlib
from abc import ABC, abstractmethod
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import ClassVar

from trade_engine.costs import Account, Costs, GapSize, Side
from trade_engine.fills import Fill, Missed, Order, TradeBook
from trade_engine.instruments import Instrument, Share
from trade_engine.market_hours import session_at
from trade_engine.prices import Price
from trade_engine.rule import Action
from trade_engine.rule_files import RuleFile
from trade_engine.safety_gate import Refused, SafetyGate
from trade_engine.second_run import SecondRun

_MINUTE = timedelta(minutes=1)


class SimulatorError(ValueError):
    """The test can't be run, or its result can't be trusted."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Test:
    """One rule on one share, starting with all the money in the account."""

    __test__ = False  # Stops pytest from taking this for one of its own.

    rule: RuleFile
    instrument: Instrument
    source: str
    prices: Iterable[Price]
    """Finished minutes of whole main sessions, oldest first. They're gone through once."""
    account: Account
    costs: Costs
    gap: GapSize = GapSize.ASSUMED


@dataclass(frozen=True, slots=True)
class Balance:
    """What the simulator says is in the account."""

    cash: Decimal
    held: Decimal


@dataclass(frozen=True, slots=True, kw_only=True)
class Result:
    simulator: str
    simulator_version: str
    rule: str
    rule_version: str
    instrument: Instrument
    source: str
    gap: GapSize
    first: datetime
    last: datetime
    """From when the first minute began to when the last one was known."""
    starting_cash: Decimal
    cash: Decimal
    held: Decimal
    last_price: Decimal
    attempts: tuple[Fill | Missed, ...]
    refused: tuple[Refused, ...]
    stopped_days: tuple[date, ...]

    @property
    def fills(self) -> tuple[Fill, ...]:
        return tuple(attempt for attempt in self.attempts if isinstance(attempt, Fill))

    @property
    def profit(self) -> Decimal:
        """After fees and the gap. Anything still held counts at its last price, before selling."""
        return self.cash + self.held * self.last_price - self.starting_cash

    @property
    def fingerprint(self) -> str:
        """The same for two runs only if everything about them is the same, down to each trade."""
        return hashlib.sha256(repr(self).encode()).hexdigest()[:16]


class Trader:
    """What a simulator talks to. For every minute, in order, it has to:

    1. call `order_for`, and carry out the order if there is one
    2. call `carried_out` with what that came to
    3. call `decide`, so the rule sees the minute only once it's over
    """

    def __init__(self, test: Test, second_run: SecondRun) -> None:
        self.gate = SafetyGate(test.account)
        self.book = TradeBook(test.costs, test.gap)
        self.refused: list[Refused] = []
        self.balance = Balance(test.account.starting_cash, Decimal(0))
        self.first: Price | None = None
        self.last: Price | None = None
        self._test = test
        self._run = test.rule.start()
        self._second_run = second_run
        self._waiting: Order | None = None
        self._expected: Fill | None = None

    def order_for(self, price: Price) -> Fill | None:
        """The order to carry out in this minute, with the price and fee it should come to."""
        self._check_carried_out()
        order = self._waiting
        if order is None or price.starts_at < order.decided_at:
            return None
        self._waiting = None
        # Only the very next minute counts. A later one would hide that nobody traded in it.
        in_time = price.starts_at - order.decided_at < _MINUTE
        attempt = self.book.fill(order, price if in_time else None, cash=self.balance.cash)
        self._expected = attempt if isinstance(attempt, Fill) else None
        return self._expected

    def carried_out(self, price: Decimal, quantity: Decimal, fee: Decimal) -> None:
        """What the simulator made of the order."""
        fill, self._expected = self._expected, None
        if fill is None:
            raise SimulatorError("The simulator made a trade that wasn't asked for.")
        if (price, quantity, fee) != (fill.price, fill.order.quantity, fill.fee):
            raise SimulatorError(
                f"The trade at {fill.minute:%Y-%m-%d %H:%M} UTC came to {quantity} at {price} with"
                f" {fee} in fees, but should be {fill.order.quantity} at {fill.price} with"
                f" {fill.fee}."
            )
        bought = quantity if fill.order.side is Side.BUY else -quantity
        self.balance = Balance(self.balance.cash + fill.cash, self.balance.held + bought)

    def decide(self, price: Price) -> None:
        """Ask the rule, now that this minute is over. Its order waits for the next minute."""
        self._check_carried_out()
        session = session_at(price.instrument, price.starts_at)
        if price.instrument != self._test.instrument or session is None or not price.close:
            raise SimulatorError(f"The price at {price.starts_at} can't be used in this test.")
        self.first = self.first or price
        self.last = price
        holding = self.balance.held > 0
        answer = self._run.decide(price, holding=holding)
        self._second_run.check(price, holding, answer)

        self.gate.update(session.day, self.balance.cash + self.balance.held * price.close)
        if self._waiting:
            return
        if holding and (answer is Action.SELL or self.gate.stopped):
            self._ask(Side.SELL, self.balance.held, price, session.closes)
        elif not holding and answer is Action.BUY:
            self._ask(Side.BUY, self._test.account.trade_size // price.close, price, session.closes)

    def finish(self, balance: Balance) -> None:
        """Call this last, with the simulator's own account."""
        self._check_carried_out()
        if self._waiting:
            self.book.miss(self._waiting, "The prices ended.")
        if balance != self.balance:
            raise SimulatorError(
                f"The simulator ended with {balance.cash} and {balance.held} held, but its trades"
                f" add up to {self.balance.cash} and {self.balance.held}."
            )

    def _ask(self, side: Side, quantity: Decimal, price: Price, closes: datetime) -> None:
        assert price.close is not None  # noqa: S101 - `decide` already refused it
        problem = self.gate.problem(side, quantity * price.close, self.balance.cash)
        if not quantity:
            problem = problem or "The trade size doesn't cover one share."
        if problem:
            self._refuse(Refused(price.known_at, problem))
            return
        order = Order(price.instrument, side, quantity, price.known_at)
        if price.known_at >= closes:
            self.book.miss(order, "The main session had ended.")
            return
        self._waiting = order

    def _refuse(self, refused: Refused) -> None:
        # A rule can ask again every minute, so only the first time each day is kept.
        for earlier in reversed(self.refused):
            if earlier.decided_at.date() != refused.decided_at.date():
                break
            if earlier.reason == refused.reason:
                return
        self.refused.append(refused)

    def _check_carried_out(self) -> None:
        if self._expected:
            raise SimulatorError("The simulator didn't carry out an order.")


class Simulator(ABC):
    """A new one goes in its own folder in `adapters`. See docs/simulator.md."""

    name: ClassVar[str]

    @abstractmethod
    def version(self) -> str:
        """The version of the program that does the work, for the result."""

    @abstractmethod
    def run(self, test: Test, trader: Trader) -> Balance:
        """Take `trader` through every price in `test`, and give the account at the end."""


def simulate(simulator: Simulator, test: Test) -> Result:
    if not isinstance(test.instrument, Share):
        raise SimulatorError("Only shares can be tested so far.")
    with SecondRun(test.rule) as second_run:
        trader = Trader(test, second_run)
        trader.finish(simulator.run(test, trader))
        second_run.finish()
    if trader.first is None or trader.last is None or trader.last.close is None:
        raise SimulatorError(f"There are no usable prices for {test.instrument.id}.")
    return Result(
        simulator=simulator.name,
        simulator_version=simulator.version(),
        rule=test.rule.name,
        rule_version=test.rule.version,
        instrument=test.instrument,
        source=test.source,
        gap=test.gap,
        first=trader.first.starts_at,
        last=trader.last.known_at,
        starting_cash=test.account.starting_cash,
        cash=trader.balance.cash,
        held=trader.balance.held,
        last_price=trader.last.close,
        attempts=tuple(trader.book.attempts),
        refused=tuple(trader.refused),
        stopped_days=tuple(trader.gate.stopped_days),
    )
