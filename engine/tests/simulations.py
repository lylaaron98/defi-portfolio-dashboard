"""Made-up prices, rules and a plain simulator, for testing simulators. SYNTHETIC only."""

import random
from collections import deque
from collections.abc import Iterable, Iterator, Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from itertools import groupby
from pathlib import Path

from trade_engine.costs import Account, load_account, load_costs
from trade_engine.fills import Fill
from trade_engine.instruments import CryptoPair, Instrument, Option, OptionType, Share
from trade_engine.market_hours import session_at, session_on
from trade_engine.option_prices import OptionMinutes, OptionPrices
from trade_engine.prices import Price, PriceKind
from trade_engine.rule_files import TEST_RULE, RuleFile, load_rule, read_rule
from trade_engine.settings import load_settings
from trade_engine.simulator import Balance, Settled, Simulator, Test, Trader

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


def made_up_years(share: Share | CryptoPair, first: date, last: date, seed: int) -> Iterator[Price]:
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
    options: OptionPrices | None = None,
) -> Test:
    settings = load_settings({})
    return Test(
        rule=rule or example_rule(),
        instrument=share,
        source="sample",
        prices=prices,
        account=account or load_account(settings),
        costs=load_costs(settings),
        options=options,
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
            if settled := trader.to_settle:
                self.settle(settled, price, trader)
        return Balance(self.cash, self.held)

    def carry_out(self, fill: Fill, trader: Trader) -> None:
        quantity = fill.order.quantity if fill.order.side == "buy" else -fill.order.quantity
        self.cash -= fill.price * quantity * each_is(fill.order.instrument) + fill.fee
        self.held += quantity
        trader.carried_out(fill.price, fill.order.quantity, fill.fee)

    def settle(self, settled: Settled, price: Price, trader: Trader) -> None:
        contract = settled.contract
        assert price.close is not None
        above = price.close - contract.strike
        worth = max(Decimal(0), above if contract.type is OptionType.CALL else -above)
        self.cash += worth * settled.quantity * 100
        self.held -= settled.quantity
        trader.was_settled(worth, settled.quantity)


def each_is(instrument: Instrument) -> int:
    return 100 if isinstance(instrument, Option) else 1


# Options


class MadeUpOptions:
    """Option prices for a test, from a plain list."""

    def __init__(self, prices: Iterable[Price]) -> None:
        self._days: dict[date, dict[datetime, dict[Option, Price]]] = {}
        for price in prices:
            option = price.instrument
            assert isinstance(option, Option)
            session = session_at(option, price.starts_at)
            assert session
            day = self._days.setdefault(session.day, {})
            day.setdefault(price.starts_at, {})[option] = price

    def on(self, day: date) -> OptionMinutes:
        return self._days.get(day, {})


def option_rule(answer: str) -> str:
    """A rule that always asks for the same option."""
    return f"""
from decimal import Decimal
from trade_engine.instruments import OptionType
from trade_engine.rule import Action, Answer, BuyOption, Minute, Rule

CALL, PUT = OptionType.CALL, OptionType.PUT

class Mine(Rule):
    trades_options = True

    def decide(self, minute: Minute) -> Answer:
        return {answer}
"""


class Chain:
    """Made-up options, worked out from the share a day at a time. The same day gives the same."""

    def __init__(self, share: Share, days: Sequence[Sequence[Price]], seed: int) -> None:
        self._share = share
        self._days = {prices[0].starts_at.date(): prices for prices in days}
        self._seed = seed
        self._last: tuple[date, OptionMinutes] | None = None

    def contracts(self, day: date) -> list[Option]:
        dates = sorted(self._days)
        at = dates.index(day)
        found = []
        for number, expiry in enumerate(dates[at : at + 5], at):
            strikes: set[int] = set()
            for session in dates[max(0, number - 4) : at + 1]:
                opened = self._days[session][0].open
                assert opened is not None
                strikes.update(range(int(opened) - 9, int(opened) + 11))
            for strike in sorted(strikes):
                for kind in OptionType:
                    found.append(Option(self._share, expiry, Decimal(strike), kind))
        return found

    def on(self, day: date) -> OptionMinutes:
        if day not in self._days:
            return {}
        if self._last is None or self._last[0] != day:
            self._last = day, self._make(day)
        return self._last[1]

    def _make(self, day: date) -> OptionMinutes:
        chance = random.Random(f"{self._seed} {day}")  # noqa: S311
        prices, contracts = self._days[day], self.contracts(day)
        minutes: dict[datetime, dict[Option, Price]] = {}
        for number, price in enumerate(prices):
            assert price.close is not None
            traded = minutes[price.starts_at] = {}
            for option in contracts:
                left = (option.expiry - day).days + 1 - number / len(prices)
                above = float(price.close - option.strike)
                if chance.random() > 0.5 - abs(above) / 40:
                    continue
                inside = max(0.0, above if option.type is OptionType.CALL else -above)
                hope = 2.5 * left**0.5 * 2.72 ** (-abs(above) / (3 * left**0.5))
                close = max(1, round(100 * (inside + hope)))
                traded[option] = bar(price.starts_at, Decimal(close) / 100, option)
        return minutes


def made_up_month(share: Share, first: date, last: date, seed: int) -> tuple[list[Price], Chain]:
    """A share, and options on it like the ones the download stores: over each one's last
    five sessions, the strikes nearest that day's opening price or an earlier one's. Most have quiet
    minutes."""
    shares = list(made_up_years(share, first, last, seed))
    chance = random.Random(seed)  # noqa: S311
    days = [list(found) for _, found in groupby(shares, lambda price: price.starts_at.date())]
    return shares, Chain(share, days, chance.randrange(1_000_000))
