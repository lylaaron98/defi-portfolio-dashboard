"""Made-up prices, rules and a plain simulator, for testing simulators. SYNTHETIC only."""

import random
from collections import deque
from collections.abc import Iterable, Iterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from trade_engine.costs import Account, load_account, load_costs
from trade_engine.fills import Fill
from trade_engine.instruments import Instrument, Share
from trade_engine.market_hours import session_on
from trade_engine.prices import Price, PriceKind
from trade_engine.rule_files import TEST_RULE, RuleFile, load_rule, read_rule
from trade_engine.settings import load_settings
from trade_engine.simulator import Balance, Simulator, Test, Trader

QQQ = Share("QQQ")
SPY = Share("SPY")
MINUTE = timedelta(minutes=1)
OPENS = datetime(2026, 1, 5, 14, 30, tzinfo=UTC)
NEXT_OPENS = OPENS + timedelta(days=1)

ALWAYS_BUYS = """
from trade_engine.rule import Action, Minute, Rule

class Mine(Rule):
    def decide(self, minute: Minute) -> Action:
        return Action.BUY
"""

# It only uses what the check on rules allows. It looks through the simulator that called it for a
# price that's still to come, and buys if that's higher.
CHEATS = """
from trade_engine.rule import Action, Minute, Rule

class Cheat(Rule):
    def decide(self, minute: Minute) -> Action:
        try:
            raise ValueError
        except ValueError as error:
            frame = error.__traceback__.tb_frame
        while frame:
            coming = getattr(frame.f_locals.get("self"), "coming", None)
            if coming:
                return Action.BUY if coming[0].close > minute.close else Action.SELL
            frame = frame.f_back
        return Action.WAIT
"""


def bar(starts_at: datetime, close: str | int | Decimal, instrument: Instrument = QQQ) -> Price:
    amount = Decimal(close)
    return Price(
        instrument=instrument,
        source="sample",
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + MINUTE,
        open=amount,
        high=amount,
        low=amount,
        close=amount,
        volume=Decimal(100),
    )


def bars(closes: Iterable[str | int], first: datetime = OPENS) -> list[Price]:
    return [bar(first + n * MINUTE, close) for n, close in enumerate(closes)]


def made_up_years(share: Share, first: date, last: date, seed: int) -> Iterator[Price]:
    """Every minute of every main session, wandering at random. The same seed gives the same."""
    chance = random.Random(seed)  # noqa: S311
    cents = 50_000
    day = first
    while day <= last:
        if session := session_on(share, day):
            moment = session.opens
            while moment < session.closes:
                cents = max(10_000, cents + chance.randint(-25, 25))
                yield bar(moment, Decimal(cents) / 100, share)
                moment += MINUTE
        day += timedelta(days=1)


def example_rule() -> RuleFile:
    return load_rule(load_settings({}), TEST_RULE)


def rule_from(folder: Path, text: str) -> RuleFile:
    path = folder / "mine.py"
    path.write_text(text, encoding="utf-8")
    return read_rule(path)


def a_test(
    prices: Iterable[Price],
    rule: RuleFile | None = None,
    account: Account | None = None,
    share: Share = QQQ,
) -> Test:
    settings = load_settings({})
    return Test(
        rule=rule or example_rule(),
        instrument=share,
        source="sample",
        prices=prices,
        account=account or load_account(settings),
        costs=load_costs(settings),
    )


class PlainSimulator(Simulator):
    """The least a simulator can be. It does the sums itself, without the engine's totals."""

    name = "plain"

    def version(self) -> str:
        return "1"

    def run(self, test: Test, trader: Trader) -> Balance:
        self.coming = deque(test.prices)
        self.cash, self.held = test.account.starting_cash, Decimal(0)
        while self.coming:
            price = self.coming.popleft()
            if fill := trader.order_for(price):
                self.carry_out(fill, trader)
            trader.decide(price)
        return Balance(self.cash, self.held)

    def carry_out(self, fill: Fill, trader: Trader) -> None:
        quantity = fill.order.quantity if fill.order.side == "buy" else -fill.order.quantity
        self.cash -= fill.price * quantity + fill.fee
        self.held += quantity
        trader.carried_out(fill.price, fill.order.quantity, fill.fee)
