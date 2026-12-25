"""Tests a rule that watches a share and buys one call or put on it at a time.

Everything in `simulator.py` holds here too. The rule still only sees the share's minutes. The
engine picks the contract, sells it before the session ends unless the rule asked to hold it, and
settles it if it's still held when it expires.
"""

from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import Decimal
from typing import ClassVar

from trade_engine.costs import CENT, GapSize, Side, units
from trade_engine.fills import Fill, Missed, Order
from trade_engine.instruments import Option, OptionType
from trade_engine.market_hours import Session, session_at
from trade_engine.option_prices import pick
from trade_engine.prices import Price
from trade_engine.rule import Action, Answer, BuyOption
from trade_engine.safety_gate import Refused
from trade_engine.second_run import SecondRun
from trade_engine.simulator import (
    Balance,
    Flag,
    Result,
    Settled,
    Simulator,
    SimulatorError,
    Test,
    Trader,
    simulate,
)

SELLING_TIME = timedelta(minutes=5)
"""How long before the session ends the engine starts trying to sell."""

_ONE = Decimal(1)


@dataclass(frozen=True, slots=True)
class _Position:
    contract: Option
    bought_on: date
    hold: bool


class OptionTrader(Trader):
    trades_options: ClassVar[bool] = True

    def __init__(self, test: Test, second_run: SecondRun) -> None:
        super().__init__(test, second_run)
        if test.options is None:
            raise SimulatorError("There are no option prices for this test.")
        self._options = test.options
        self._traded: dict[Option, Price] = {}
        """The last trade in each contract so far. A contract is only here once it has traded."""
        self._position: _Position | None = None
        self._asked: BuyOption | None = None

    def carried_out(self, price: Decimal, quantity: Decimal, fee: Decimal) -> None:
        fill = self._expected
        super().carried_out(price, quantity, fee)
        assert fill is not None  # noqa: S101 - or it was refused just now
        self._position = None
        if fill.order.side is Side.BUY:
            contract = fill.order.instrument
            assert isinstance(contract, Option) and self._asked  # noqa: S101
            session = session_at(contract, fill.minute)
            assert session  # noqa: S101 - no order waits past the end of one
            self._position = _Position(contract, session.day, self._asked.hold)

    def was_settled(self, price: Decimal, quantity: Decimal) -> None:
        super().was_settled(price, quantity)
        self._position = None

    def decide(self, price: Price) -> None:
        for contract, trade in self._trades_in(price).items():
            if trade.known_at <= price.known_at:
                self._traded[contract] = trade
        super().decide(price)

    def finish(self, balance: Balance) -> None:
        super().finish(balance)
        contract, last_price = self.last_price()
        if contract is None or last_price is not None:
            return
        assert self.last  # noqa: S101
        session = session_at(contract, self.last.starts_at)
        if session and contract.expiry < session.day:
            reason = "It expired on a day that couldn't be used, so what it was worth isn't known."
        else:
            traded = self._traded[contract].known_at
            reason = (
                f"Nobody traded it after {traded:%Y-%m-%d %H:%M} UTC, so its value isn't known."
            )
        self.flags.append(Flag(contract, self.last.known_at, reason))

    def last_price(self) -> tuple[Option | None, Decimal | None]:
        if self._position is None or self.last is None:
            return None, None
        contract = self._position.contract
        trade = self._traded[contract]
        # An older trade says nothing about what it's worth now.
        return contract, trade.close if trade.starts_at == self.last.starts_at else None

    def _fill(self, order: Order, price: Price | None) -> Fill | Missed:
        assert isinstance(order.instrument, Option)  # noqa: S101
        trade = self._trades_in(price).get(order.instrument) if price else None
        # The price it was picked at can be old, so the limit is checked again.
        largest = self._test.account.largest_trade
        return self.book.fill(order, trade, cash=self.balance.cash, largest=largest)

    def _worth(self, price: Price, session: Session) -> Decimal:
        """Between trades this has to use the last one. A result never does."""
        if self._position is None:
            return Decimal(0)
        contract = self._position.contract
        each = self._traded[contract].close
        if _expires_now(contract, price, session):
            each = _worth_at_expiry(contract, price)
        assert each is not None  # noqa: S101 - it was filled at a trade
        return self.balance.held * units(contract) * each

    def _act(self, answer: Answer, price: Price, session: Session) -> None:
        position = self._position
        if position is None:
            if isinstance(answer, BuyOption):
                self._buy(answer, price, session)
            return
        contract = position.contract
        if contract.expiry < session.day:
            return  # Its last day couldn't be used. `finish` says so.
        if price.known_at >= session.closes:
            if not position.hold:
                self.flags.append(
                    Flag(
                        contract,
                        price.known_at,
                        "Nobody traded it, so it couldn't be sold in time.",
                    )
                )
            if _expires_now(contract, price, session):
                self.to_settle = Settled(
                    contract,
                    self.balance.held,
                    price.known_at,
                    closing_price(price),
                    _worth_at_expiry(contract, price),
                )
                return
        elif not position.hold and (
            session.closes - price.known_at <= SELLING_TIME or position.bought_on != session.day
        ):
            answer = Action.SELL
        if answer is Action.SELL or self.gate.stopped:
            self._ask(Side.SELL, contract, self.balance.held, Decimal(0), price, session)

    def _buy(self, wanted: BuyOption, price: Price, session: Session) -> None:
        if not wanted.hold and session.closes - price.known_at <= SELLING_TIME:
            self._refuse(Refused(price.known_at, "The session was about to end."))
            return
        contract = pick(wanted, price, session.day, self._traded)
        if contract is None:
            self._refuse(Refused(price.known_at, "No contract that had traded by then fits."))
            return
        last = self._traded[contract].close
        assert last is not None  # noqa: S101 - it's a trade
        self._asked = wanted
        self._ask(Side.BUY, contract, _ONE, last * units(contract), price, session)

    def _trades_in(self, price: Price) -> Mapping[Option, Price]:
        """Every contract that traded in the same minute as this share price."""
        session = session_at(price.instrument, price.starts_at)
        return self._options.on(session.day).get(price.starts_at, {}) if session else {}


def simulate_options(simulator: Simulator, test: Test) -> tuple[Result, Result]:
    """The same test with the narrow and then the wide gap. The real answer may be outside both."""
    prices = tuple(test.prices)
    narrow, wide = (
        simulate(simulator, replace(test, prices=prices, gap=gap), OptionTrader)
        for gap in (GapSize.NARROW, GapSize.WIDE)
    )
    return narrow, wide


def _expires_now(contract: Option, price: Price, session: Session) -> bool:
    return contract.expiry == session.day and price.known_at >= session.closes


def closing_price(price: Price) -> Decimal:
    """The share's price to settle with. Closing prices are in whole cents."""
    assert price.close is not None  # noqa: S101
    return price.close.quantize(CENT)


def _worth_at_expiry(contract: Option, price: Price) -> Decimal:
    above = closing_price(price) - contract.strike
    return max(above if contract.type is OptionType.CALL else -above, Decimal(0))
