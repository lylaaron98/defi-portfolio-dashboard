"""Tests a trading rule on past prices, with any simulator. Nothing is ever sent to a broker.

A `Simulator` keeps the account and carries out orders. Everything that decides is in `Trader`, so
it's the same whichever simulator is used: the rule, the trade size, the safety gate, and which
minute an order fills in. Each trade is worked out on both sides, and they have to agree to the
cent. Options add to this in `option_simulator.py`. Crypto works like a share that can be split and
whose market never closes.
"""

import hashlib
from abc import ABC, abstractmethod
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import ClassVar

from trade_engine.costs import Account, Costs, GapSize, Side, units
from trade_engine.fills import Fill, Missed, Order, TradeBook
from trade_engine.instruments import CryptoPair, Instrument, Option, Share
from trade_engine.market_hours import Session, never_closes, session_at
from trade_engine.option_prices import OptionPrices
from trade_engine.prices import Price
from trade_engine.rule import Action, Answer
from trade_engine.rule_files import RuleFile
from trade_engine.safety_gate import Refused, SafetyGate
from trade_engine.second_run import SecondRun

_MINUTE = timedelta(minutes=1)
# Crypto is bought in steps this small. Exchanges have their own, and allow this for large coins.
COIN_STEP = Decimal("0.0001")


class SimulatorError(ValueError):
    """The test can't be run, or its result can't be trusted."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Test:
    """One rule on one share or crypto pair, starting with all the money in the account."""

    __test__ = False  # Stops pytest from taking this for one of its own.

    rule: RuleFile
    instrument: Instrument
    source: str
    prices: Iterable[Price]
    """Finished minutes of whole main sessions, oldest first. They're gone through once."""
    account: Account
    costs: Costs
    gap: GapSize = GapSize.ASSUMED
    options: OptionPrices | None = None
    """The share's options, for a rule that trades those."""


@dataclass(frozen=True, slots=True)
class Balance:
    """What the simulator says is in the account."""

    cash: Decimal
    held: Decimal


@dataclass(frozen=True, slots=True)
class Settled:
    """An option that was still held when it expired."""

    contract: Option
    quantity: Decimal
    at: datetime
    share_price: Decimal
    """The share's last trade of the session, to the cent."""
    price: Decimal
    """What each option was worth per share, using that price. Zero if it was worthless."""

    @property
    def cash(self) -> Decimal:
        return self.price * self.quantity * units(self.contract)


@dataclass(frozen=True, slots=True)
class Flag:
    """Something about a position that makes the result less certain."""

    contract: Option
    at: datetime
    reason: str


@dataclass(frozen=True, slots=True)
class Day:
    """How the whole account did in one session, with what's held at its last price."""

    day: date
    worth: Decimal
    """When the session ended."""
    fall: Decimal
    """The furthest it was below its highest point so far, at the end of any minute."""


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
    contract: Option | None
    """The option that's still held, if there is one."""
    last_price: Decimal | None
    """None if what's held has no price from the last minute, so its value isn't known."""
    attempts: tuple[Fill | Missed, ...]
    refused: tuple[Refused, ...]
    stopped_days: tuple[date, ...]
    days: tuple[Day, ...]
    settled: tuple[Settled, ...]
    flags: tuple[Flag, ...]

    @property
    def fills(self) -> tuple[Fill, ...]:
        return tuple(attempt for attempt in self.attempts if isinstance(attempt, Fill))

    @property
    def profit(self) -> Decimal | None:
        """After fees and the gap. Anything still held counts at its last price, before selling.

        None if the value of what's held isn't known.
        """
        change = self.cash - self.starting_cash
        if not self.held:
            return change
        if self.last_price is None:
            return None
        return change + self.held * units(self.contract or self.instrument) * self.last_price

    @property
    def fingerprint(self) -> str:
        """The same for two runs only if everything about them is the same, down to each trade."""
        return hashlib.sha256(repr(self).encode()).hexdigest()[:16]


class Trader:
    """What a simulator talks to. For every minute, in order, it has to:

    1. call `order_for`, and carry out the order if there is one
    2. call `carried_out` with what that came to
    3. call `decide`, so the rule sees the minute only once it's over
    4. if there's something `to_settle`, settle it and call `was_settled`
    """

    trades_options: ClassVar[bool] = False

    def __init__(self, test: Test, second_run: SecondRun) -> None:
        self.gate = SafetyGate(test.account)
        self.book = TradeBook(test.costs, test.gap)
        self.refused: list[Refused] = []
        self.balance = Balance(test.account.starting_cash, Decimal(0))
        self.to_settle: Settled | None = None
        self.settled: list[Settled] = []
        self.flags: list[Flag] = []
        self.days: list[Day] = []
        self.first: Price | None = None
        self.last: Price | None = None
        self._test = test
        self._run = test.rule.start()
        if self._run.trades_options is not self.trades_options:
            what = "options" if self._run.trades_options else "shares"
            raise SimulatorError(f"The rule {test.rule.name} trades {what}, so test it with those.")
        self._second_run = second_run
        self._waiting: Order | None = None
        self._expected: Fill | None = None
        self._highest = test.account.starting_cash

    def order_for(self, price: Price) -> Fill | None:
        """The order to carry out in this minute, with the price and fee it should come to."""
        self._check_carried_out()
        order = self._waiting
        if order is None or price.starts_at < order.decided_at:
            return None
        self._waiting = None
        # Only the very next minute counts. A later one would hide that nobody traded in it.
        in_time = price.starts_at - order.decided_at < _MINUTE
        attempt = self._fill(order, price if in_time else None)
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

    def was_settled(self, price: Decimal, quantity: Decimal) -> None:
        """What the simulator made of an option that expired."""
        settled, self.to_settle = self.to_settle, None
        if settled is None:
            raise SimulatorError("The simulator settled something that hadn't expired.")
        if (price, quantity) != (settled.price, settled.quantity):
            raise SimulatorError(
                f"{settled.contract.id} was settled as {quantity} at {price}, but should be"
                f" {settled.quantity} at {settled.price}."
            )
        self.settled.append(settled)
        self.balance = Balance(self.balance.cash + settled.cash, self.balance.held - quantity)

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

        worth = self.balance.cash + self._worth(price, session)
        self.gate.update(session.day, worth)
        self._keep_day(session.day, worth)
        if not self._waiting:
            self._act(answer, price, session)

    def _keep_day(self, day: date, worth: Decimal) -> None:
        self._highest = max(self._highest, worth)
        fall = self._highest - worth
        if self.days and self.days[-1].day == day:
            fall = max(fall, self.days.pop().fall)
        self.days.append(Day(day, worth, fall))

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

    def last_price(self) -> tuple[Option | None, Decimal | None]:
        """The option that's still held, if it is one, and the last price of what's held."""
        return None, self.last.close if self.last else None

    # What's different for options

    def _fill(self, order: Order, price: Price | None) -> Fill | Missed:
        return self.book.fill(order, price, cash=self.balance.cash)

    def _worth(self, price: Price, session: Session) -> Decimal:
        """What's held is worth this much, for the safety gate."""
        return self.balance.held * _close(price)

    def _act(self, answer: Answer, price: Price, session: Session) -> None:
        """Turn the rule's answer into an order, if the safety gate agrees."""
        held, close = self.balance.held, _close(price)
        if held:
            if answer is Action.SELL or self.gate.stopped:
                self._ask(Side.SELL, price.instrument, held, held * close, price, session)
        elif answer is Action.BUY:
            step = COIN_STEP if isinstance(price.instrument, CryptoPair) else Decimal(1)
            quantity = self._test.account.trade_size // (close * step) * step
            self._ask(Side.BUY, price.instrument, quantity, quantity * close, price, session)

    # The same for both

    def _ask(
        self,
        side: Side,
        instrument: Instrument,
        quantity: Decimal,
        worth: Decimal,
        price: Price,
        session: Session,
    ) -> None:
        problem = self.gate.problem(side, worth, self.balance.cash)
        if not quantity:
            smallest = f"{COIN_STEP} coins" if isinstance(instrument, CryptoPair) else "one share"
            problem = problem or f"The trade size doesn't cover {smallest}."
        if problem:
            self._refuse(Refused(price.known_at, problem))
            return
        order = Order(instrument, side, quantity, price.known_at)
        if price.known_at >= session.closes and not never_closes(instrument):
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
        if self.to_settle:
            raise SimulatorError("The simulator didn't settle an option that expired.")


class Simulator(ABC):
    """A new one goes in its own folder in `adapters`. See docs/simulator.md."""

    name: ClassVar[str]

    @abstractmethod
    def version(self) -> str:
        """The version of the program that does the work, for the result."""

    @abstractmethod
    def run(self, test: Test, trader: Trader) -> Balance:
        """Take `trader` through every price in `test`, and give the account at the end."""


def _close(price: Price) -> Decimal:
    assert price.close is not None  # noqa: S101 - `decide` already refused it
    return price.close


def simulate(simulator: Simulator, test: Test, kind: type[Trader] = Trader) -> Result:
    """Test a rule that trades shares or crypto. For options, use `simulate_options`."""
    if not isinstance(test.instrument, Share | CryptoPair):
        raise SimulatorError("Only rules that watch a share or a crypto pair can be tested.")
    with SecondRun(test.rule) as second_run:
        trader = kind(test, second_run)
        trader.finish(simulator.run(test, trader))
        second_run.finish()
    if trader.first is None or trader.last is None or trader.last.close is None:
        raise SimulatorError(f"There are no usable prices for {test.instrument.id}.")
    contract, last_price = trader.last_price()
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
        contract=contract,
        last_price=last_price,
        attempts=tuple(trader.book.attempts),
        refused=tuple(trader.refused),
        stopped_days=tuple(trader.gate.stopped_days),
        days=tuple(trader.days),
        settled=tuple(trader.settled),
        flags=tuple(trader.flags),
    )
