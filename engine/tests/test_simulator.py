"""How a test of a rule runs, whichever simulator does it. SYNTHETIC only."""

from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from simulations import (
    ALWAYS_BUYS,
    CHEATS,
    MINUTE,
    NEXT_OPENS,
    OPENS,
    PlainSimulator,
    a_test,
    bar,
    bars,
    rule_from,
)

from trade_engine import simulator as simulator_module
from trade_engine.adapters import SIMULATOR
from trade_engine.costs import load_account
from trade_engine.data_check import DayReport, Finding, Kind
from trade_engine.fills import Fill, Missed
from trade_engine.instruments import CryptoPair, Pool
from trade_engine.market_hours import session_at
from trade_engine.prices import Price
from trade_engine.rule_files import RuleError
from trade_engine.second_run import PeekingError
from trade_engine.settings import load_settings
from trade_engine.simulator import Balance, Result, SimulatorError, Test, Trader, simulate
from trade_engine.usable_days import UsableDays

ACCOUNT = load_account(load_settings({}))


def run(test: Test) -> Result:
    return simulate(PlainSimulator(), test)


class NoSecondRun:
    """Lets a test see what would happen without the check."""

    def __init__(self, _: object) -> None: ...
    def __enter__(self) -> "NoSecondRun":
        return self

    def __exit__(self, *_: object) -> None: ...
    def check(self, *_: object) -> None: ...
    def finish(self) -> None: ...


# When an order fills


@settings(max_examples=60)
@given(closes=st.lists(st.integers(90, 110), min_size=2, max_size=60))
def test_no_trade_is_ever_at_a_price_from_before_its_decision(closes: Sequence[int]) -> None:
    prices = {price.starts_at: price for price in bars(closes)}
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(simulator_module, "SecondRun", NoSecondRun)
        result = run(a_test(list(prices.values())))
    for fill in result.fills:
        assert fill.minute == fill.order.decided_at
        assert fill.last_trade == prices[fill.minute].close


def test_an_order_with_no_trade_in_the_next_minute_is_missed(tmp_path: Path) -> None:
    prices = bars([100, 100, 100, 100])
    del prices[1]
    result = run(a_test(prices, rule_from(tmp_path, ALWAYS_BUYS)))
    missed, fill = result.attempts
    assert isinstance(missed, Missed)
    assert missed.reason == "There was no trade in that minute."
    assert isinstance(fill, Fill)
    assert fill.minute == OPENS + 3 * MINUTE


def test_an_order_from_the_last_minute_never_fills_the_next_day(tmp_path: Path) -> None:
    last = OPENS + 389 * MINUTE
    prices = [bar(last, 100), *bars([100, 100], NEXT_OPENS)]
    result = run(a_test(prices, rule_from(tmp_path, ALWAYS_BUYS)))
    missed, fill = result.attempts
    assert isinstance(missed, Missed)
    assert missed.reason == "The main session had ended."
    assert isinstance(fill, Fill)
    assert fill.minute == NEXT_OPENS + MINUTE


def test_an_order_still_waiting_when_the_prices_end_is_missed(tmp_path: Path) -> None:
    (missed,) = run(a_test(bars([100]), rule_from(tmp_path, ALWAYS_BUYS))).attempts
    assert isinstance(missed, Missed)
    assert missed.reason == "The prices ended."


# Size and limits


def test_the_loss_limit_sells_and_stops_trading_for_that_day_only(tmp_path: Path) -> None:
    # 20 shares at 100.01, with 2.16 in fees. The account is down 82.36 at 96, and 122.36 at 94.
    prices = bars([100, 100, 96, 94, 94, 94, 94]) + bars([94, 94, 94], NEXT_OPENS)
    result = run(a_test(prices, rule_from(tmp_path, ALWAYS_BUYS)))
    assert [(fill.order.side, fill.minute) for fill in result.fills] == [
        ("buy", OPENS + MINUTE),
        ("sell", OPENS + 4 * MINUTE),
        ("buy", NEXT_OPENS + MINUTE),
    ]
    assert result.stopped_days == (OPENS.date(),)
    assert [refused.reason for refused in result.refused] == ["The daily loss limit was reached."]


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"trade_size": Decimal(2600)}, "It's above the largest trade allowed."),
        ({"trade_size": Decimal(99)}, "The trade size doesn't cover one share."),
        ({"starting_cash": Decimal(1500)}, "There isn't enough money for it."),
    ],
)
def test_a_purchase_the_gate_refuses_never_becomes_an_order(
    tmp_path: Path, change: dict[str, Decimal], reason: str
) -> None:
    account = replace(ACCOUNT, **change)
    result = run(a_test(bars([100, 100, 100]), rule_from(tmp_path, ALWAYS_BUYS), account))
    assert result.attempts == ()
    # The rule asked three times.
    assert [refused.reason for refused in result.refused] == [reason]


def test_the_account_never_goes_below_zero(tmp_path: Path) -> None:
    # 2,000 is enough for 20 shares at 100, but not for the gap and fees too.
    account = replace(ACCOUNT, starting_cash=Decimal(2000))
    result = run(a_test(bars([100, 100]), rule_from(tmp_path, ALWAYS_BUYS), account))
    missed = result.attempts[0]
    assert isinstance(missed, Missed)
    assert "wasn't enough money" in missed.reason
    assert result.cash == 2000


# Rules that can't be trusted


def test_a_rule_that_reads_the_next_minute_is_caught(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cheat = rule_from(tmp_path, CHEATS)
    prices = bars([100, 101, 102, 101, 100, 103, 104] * 5)
    with pytest.raises(PeekingError, match="when later prices were out of reach"):
        run(a_test(prices, cheat))
    # Without the check it would have gone through, so it's the check that catches it.
    monkeypatch.setattr(simulator_module, "SecondRun", NoSecondRun)
    assert run(a_test(prices, cheat)).fills


def test_a_rule_that_cant_repeat_its_answers_is_caught(tmp_path: Path) -> None:
    # Python puts a set of text in a different order each time it starts.
    text = """
from trade_engine.rule import Action, Minute, Rule

class Mine(Rule):
    count = 0

    def decide(self, minute: Minute) -> Action:
        self.count += 1
        first = next(iter({f"{self.count} buy", f"{self.count} wait"}))
        return Action.BUY if first.endswith("buy") else Action.WAIT
"""
    with pytest.raises(PeekingError, match="different answers to the same"):
        run(a_test(bars([100] * 390), rule_from(tmp_path, text)))


def test_a_mistake_in_a_rule_is_reported_as_one(tmp_path: Path) -> None:
    text = ALWAYS_BUYS.replace("Action.BUY", "1 / 0")
    with pytest.raises(RuleError, match="stopped at 2026-01-05 14:31 UTC") as raised:
        run(a_test(bars([100, 100]), rule_from(tmp_path, text)))
    assert not isinstance(raised.value, PeekingError)


def test_a_rule_that_changes_during_the_test_is_refused(tmp_path: Path) -> None:
    rule = rule_from(tmp_path, ALWAYS_BUYS)
    rule_from(tmp_path, ALWAYS_BUYS + "# changed")
    with pytest.raises(PeekingError, match="Its file changed"):
        run(a_test(bars([100]), rule))


# Simulators that can't be trusted


class Wrong(PlainSimulator):
    def carry_out(self, fill: Fill, trader: Trader) -> None:
        trader.carried_out(fill.price - Decimal("0.01"), fill.order.quantity, fill.fee)


class Forgetful(PlainSimulator):
    def carry_out(self, fill: Fill, trader: Trader) -> None: ...


class Short(PlainSimulator):
    def run(self, test: Test, trader: Trader) -> Balance:
        balance = super().run(test, trader)
        return replace(balance, cash=balance.cash - Decimal("0.01"))


@pytest.mark.parametrize(
    ("wrong", "problem"),
    [(Wrong(), "but should be"), (Forgetful(), "didn't carry out"), (Short(), "add up to")],
)
def test_a_simulator_that_is_a_cent_out_is_refused(wrong: PlainSimulator, problem: str) -> None:
    with pytest.raises(SimulatorError, match=problem):
        simulate(wrong, a_test(bars([100, 104, 102, 98, 100])))


def test_only_shares_with_prices_can_be_tested() -> None:
    with pytest.raises(SimulatorError, match="no usable prices"):
        run(a_test([]))
    with pytest.raises(SimulatorError, match="watch a share"):
        run(replace(a_test([]), instrument=Pool(1, "0x" + "1" * 40)))
    with pytest.raises(SimulatorError, match="can't be used"):
        run(a_test([bar(OPENS - MINUTE, 100)]))


# Crypto

ETH = CryptoPair("ETH", "USDT")
MIDNIGHT = datetime(2026, 1, 6, tzinfo=UTC)


def test_part_of_a_coin_is_bought_and_no_fraction_of_a_cent_goes_missing() -> None:
    # The test rule buys after 3,120, when 2,000 covers 0.6410 coins, and sells after 2,940.
    #   Bought at 3,060 + 0.306, up to a cent:  0.6410 x 3,060.31 = 1,961.65871, fees 3.93
    #   Sold at 3,000 - 0.30:                   0.6410 x 2,999.70 = 1,922.80770, fees 3.85
    #   10,000 - 1,961.65871 - 3.93 + 1,922.8077 - 3.85 = 9,953.36899
    prices = [
        bar(MIDNIGHT + n * MINUTE, close, ETH)
        for n, close in enumerate([3000, 3120, 3060, 2940, 3000])
    ]
    for simulator in (PlainSimulator(), SIMULATOR()):
        result = simulate(simulator, replace(a_test(prices), instrument=ETH))
        buy, sell = result.fills
        assert buy.order.quantity == sell.order.quantity == Decimal("0.6410")
        assert (buy.price, buy.fee) == (Decimal("3060.31"), Decimal("3.93"))
        assert (sell.price, sell.fee) == (Decimal("2999.70"), Decimal("3.85"))
        assert (result.cash, result.held) == (Decimal("9953.36899"), Decimal(0))


def test_an_order_from_the_last_minute_of_a_day_fills_in_the_next_because_crypto_never_closes(
    tmp_path: Path,
) -> None:
    prices = [bar(MIDNIGHT + n * MINUTE, 3000, ETH) for n in (-1, 0)]
    result = run(replace(a_test(prices, rule_from(tmp_path, ALWAYS_BUYS)), instrument=ETH))
    assert [fill.minute for fill in result.fills] == [MIDNIGHT]


# Which days are used


def report(prices: Sequence[Price], *findings: Finding) -> tuple[DayReport, Sequence[Price]]:
    session = session_at(prices[0].instrument, prices[-1].starts_at)
    assert session
    day = DayReport(
        instrument=prices[0].instrument,
        day=session.day,
        session=session,
        expected=len(prices),
        stored=len(prices),
        high=None,
        low=None,
        close=None,
        notes=(),
        findings=findings,
    )
    return day, prices


def test_only_whole_main_sessions_with_nothing_wrong_are_used() -> None:
    whole = bars([100] * 390)
    gap = Finding(Kind.UNEXPLAINED, NEXT_OPENS, 1, "SYNTHETIC")
    after = [bars([100] * 390, OPENS + timedelta(days=n)) for n in range(1, 4)]
    odd = Finding(Kind.ODD, OPENS, 1, "SYNTHETIC")
    days = UsableDays(
        [
            report([bar(OPENS - MINUTE, 99), *whole], odd),
            report(after[0], gap),
            report(after[1][5:]),
            report(after[2][:-1]),
        ]
    )
    assert list(days) == whole
    assert days.used == [OPENS.date()]
    assert [left.day.day for left in days.left_out] == [6, 7, 8]


def test_the_rule_is_told_what_it_holds(tmp_path: Path) -> None:
    text = """
from trade_engine.rule import Action, Minute, Rule

class Mine(Rule):
    def decide(self, minute: Minute) -> Action:
        return Action.SELL if minute.holding else Action.BUY
"""
    result = run(a_test(bars([100] * 6), rule_from(tmp_path, text)))
    # Each order fills in the minute after, and the rule knows by the end of that minute.
    assert [fill.order.side.value for fill in result.fills] == ["buy", "sell"] * 2 + ["buy"]
    assert result.held == 20
