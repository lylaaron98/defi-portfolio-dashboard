"""Calls and puts with NautilusTrader. SYNTHETIC: every price here is made up."""

from dataclasses import replace
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from simulations import (
    MINUTE,
    OPENS,
    QQQ,
    SPY,
    MadeUpOptions,
    PlainSimulator,
    a_test,
    bar,
    bars,
    made_up_month,
    option_rule,
    rule_from,
)

from trade_engine.adapters.nautilus import NautilusSimulator
from trade_engine.costs import load_account
from trade_engine.instruments import Instrument, Option, OptionType, Share
from trade_engine.option_simulator import simulate_options
from trade_engine.rule_files import OPTIONS_TEST_RULE, load_rule
from trade_engine.settings import load_settings
from trade_engine.simulator import Simulator, Test

FIRST, LAST = date(2026, 11, 2), date(2026, 11, 30)
EACH = pytest.mark.parametrize("simulator", [NautilusSimulator(), PlainSimulator()])
CALL, PUT = OptionType.CALL, OptionType.PUT


@EACH
@pytest.mark.parametrize(
    ("kind", "closes_at", "each", "narrow", "wide"),
    [
        # One contract at a last trade of 2.00, held until it expires at a strike of 500.
        #   Narrow: bought at 2.00 + 0.01, so 201.00. Wide: 2.00 + 0.06, so 206.00.
        #   Fees: (2.00 + 0.50) + 8% + 0.03 = 2.73, and nothing to settle.
        # Winning: 503.25 - 500 = 3.25, so 325.00. 325 - 201 - 2.73 = 121.27, or 116.27.
        (CALL, "503.25", "3.25", "121.27", "116.27"),
        (PUT, "496.75", "3.25", "121.27", "116.27"),
        # Losing: 0.50, so 50.00. 50 - 201 - 2.73 = -153.73, or -158.73.
        (CALL, "500.50", "0.50", "-153.73", "-158.73"),
        (PUT, "499.50", "0.50", "-153.73", "-158.73"),
        # Worthless: all of it is lost. -201 - 2.73 = -203.73, or -208.73.
        (CALL, "500", "0", "-203.73", "-208.73"),
        (CALL, "499.99", "0", "-203.73", "-208.73"),
        (PUT, "500.01", "0", "-203.73", "-208.73"),
    ],
)
def test_expiries_match_examples_worked_out_by_hand(
    tmp_path: Path,
    simulator: Simulator,
    kind: OptionType,
    closes_at: str,
    each: str,
    narrow: str,
    wide: str,
) -> None:
    contract = Option(QQQ, OPENS.date(), Decimal(500), kind)
    shares = [*bars([500, 500]), bar(OPENS + 389 * MINUTE, closes_at)]
    options = [bar(OPENS + n * MINUTE, 2, contract) for n in range(2)]
    name = "CALL" if kind is CALL else "PUT"
    answer = f"Action.WAIT if minute.holding else BuyOption({name}, hold=True)"
    rule = rule_from(tmp_path, option_rule(answer))
    results = simulate_options(simulator, a_test(shares, rule, options=MadeUpOptions(options)))
    assert [result.profit for result in results] == [Decimal(narrow), Decimal(wide)]
    for result in results:
        (settled,) = result.settled
        assert (settled.contract, settled.price) == (contract, Decimal(each))
        assert settled.quantity == 1
        assert result.held == 0
        assert not result.flags


@EACH
def test_a_sale_matches_an_example_worked_out_by_hand(tmp_path: Path, simulator: Simulator) -> None:
    # Narrow: bought at 2.01 and sold at 3.00 - 0.015, rounded down to 2.98.
    #   298 - 201 - 2.73 - 2.73 = 91.54
    # Wide: bought at 2.06 and sold at 3.00 - 0.09 = 2.91.
    #   291 - 206 - 2.73 - 2.73 = 79.54
    contract = Option(QQQ, OPENS.date(), Decimal(500), CALL)
    options = [bar(OPENS + n * MINUTE, close, contract) for n, close in enumerate("2233")]
    rule = rule_from(tmp_path, option_rule("Action.SELL if minute.holding else BuyOption(CALL)"))
    test = a_test(bars([500] * 3), rule, options=MadeUpOptions(options))
    # It would buy again after the third minute, but the prices end.
    assert [result.profit for result in simulate_options(simulator, test)] == [
        Decimal("91.54"),
        Decimal("79.54"),
    ]


def test_an_option_nobody_would_buy_is_given_away(tmp_path: Path) -> None:
    # At 0.01, half of either gap leaves a bid of nothing.
    contract = Option(QQQ, OPENS.date(), Decimal(500), CALL)
    options = [bar(OPENS + n * MINUTE, "0.01", contract) for n in range(3)]
    rule = rule_from(tmp_path, option_rule("Action.SELL if minute.holding else BuyOption(CALL)"))
    test = a_test(bars([500] * 3), rule, options=MadeUpOptions(options))
    for simulator in (NautilusSimulator(), PlainSimulator()):
        for result in simulate_options(simulator, test):
            assert result.fills[1].price == 0
            assert result.held == 0


def a_month(share: Share, seed: int) -> Test:
    # Room to trade all day, so the loss limit doesn't stop it straight away.
    settings = load_settings({})
    account = replace(load_account(settings), daily_loss_limit=Decimal(1000))
    prices, options = made_up_month(share, FIRST, LAST, seed)
    rule = load_rule(settings, OPTIONS_TEST_RULE)
    account = replace(account, starting_cash=Decimal(100000))
    return a_test(prices, rule, account, share, options)


@pytest.mark.parametrize(("share", "seed"), [(QQQ, 3), (SPY, 4)], ids=["QQQ", "SPY"])
def test_the_test_rule_runs_over_a_month_with_both_gaps(share: Share, seed: int) -> None:
    test = a_month(share, seed)
    results = simulate_options(NautilusSimulator(), test)
    first_known = when_first_known(test)
    for result in results:
        assert (result.first.date(), result.last.date()) == (FIRST, LAST)
        assert result.fills[-1].minute.date() == LAST
        assert result.held == 0
        assert result.profit is not None
        for fill in result.fills:
            assert first_known[fill.order.instrument] <= fill.order.decided_at
    if share == QQQ:
        # A much plainer simulator gives the same, down to each trade.
        for result, plain in zip(results, simulate_options(PlainSimulator(), test), strict=True):
            named = replace(
                plain, simulator=result.simulator, simulator_version=result.simulator_version
            )
            assert named == result


def when_first_known(test: Test) -> dict[Instrument, datetime]:
    assert test.options
    found: dict[Instrument, datetime] = {}
    for day in sorted({price.starts_at.date() for price in test.prices}):
        for moment, traded in test.options.on(day).items():
            for contract in traded:
                found.setdefault(contract, moment + MINUTE)
    return found
