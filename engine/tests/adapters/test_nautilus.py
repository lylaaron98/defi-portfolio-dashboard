"""Tests of a rule with NautilusTrader. SYNTHETIC: every price here is made up."""

import os
import re
from collections.abc import Iterator
from dataclasses import replace
from datetime import date
from decimal import Decimal
from importlib.metadata import PackageNotFoundError
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from simulations import (
    CHEATS,
    MINUTE,
    OPENS,
    QQQ,
    SPY,
    PlainSimulator,
    a_test,
    bars,
    made_up_years,
    rule_from,
)

from trade_engine.__main__ import main
from trade_engine.adapters import PRICE_SOURCE
from trade_engine.adapters.nautilus import NautilusSimulator
from trade_engine.costs import load_account
from trade_engine.database import connect
from trade_engine.fills import Missed
from trade_engine.instruments import CryptoPair, Share
from trade_engine.rule_files import RuleError
from trade_engine.second_run import PeekingError
from trade_engine.settings import load_settings
from trade_engine.simulator import Result, SimulatorError, Test, simulate

FIRST, LAST = date(2024, 12, 26), date(2026, 12, 24)


def test_the_test_rule_matches_an_example_worked_out_by_hand() -> None:
    # The rule buys after 104, when 2,000 covers 19 shares, and sells after 98.
    #   Bought at 102 + 0.01:  19 x 102.01 = 1,938.19, fees 2.00 + 8% = 2.16
    #   Sold at 100 - 0.01:    19 x 99.99 = 1,899.81, fees 2.16 + 0.0190 = 2.18
    #   10,000 - 1,938.19 - 2.16 + 1,899.81 - 2.18 = 9,957.28
    result = simulate(NautilusSimulator(), a_test(bars([100, 104, 102, 98, 100, 108])))
    buy, sell = result.fills
    assert (buy.minute, buy.price, buy.fee) == (
        OPENS + 2 * MINUTE,
        Decimal("102.01"),
        Decimal("2.16"),
    )
    assert (sell.minute, sell.price, sell.fee) == (
        OPENS + 4 * MINUTE,
        Decimal("99.99"),
        Decimal("2.18"),
    )
    assert buy.order.quantity == sell.order.quantity == 19
    assert (result.cash, result.held, result.profit) == (
        Decimal("9957.28"),
        Decimal(0),
        Decimal("-42.72"),
    )
    # It asks to buy again after 108, but there's no later minute.
    assert isinstance(result.attempts[-1], Missed)


def two_year_test(share: Share, seed: int) -> Test:
    # Enough money to pay fees for the whole time, so the rule never has to stop.
    account = replace(load_account(load_settings({})), starting_cash=Decimal(100000))
    return a_test(made_up_years(share, FIRST, LAST, seed), account=account, share=share)


@pytest.fixture(scope="module", params=[(QQQ, 1), (SPY, 2)], ids=["QQQ", "SPY"])
def two_years(request: pytest.FixtureRequest) -> Iterator[tuple[Share, int, Result]]:
    share, seed = request.param
    yield share, seed, simulate(NautilusSimulator(), two_year_test(share, seed))


def test_the_test_rule_runs_over_two_years_and_twice_gives_the_same(
    two_years: tuple[Share, int, Result],
) -> None:
    share, seed, first = two_years
    assert (first.first.date(), first.last.date()) == (FIRST, LAST)
    assert first.fills[-1].minute.date() == LAST
    assert first.held == 0
    again = simulate(NautilusSimulator(), two_year_test(share, seed))
    assert again == first
    assert again.fingerprint == first.fingerprint


def test_another_simulator_gives_the_same_trades() -> None:
    # Enough days for the loss limit to be reached too.
    prices = list(made_up_years(QQQ, FIRST, date(2025, 4, 30), 1))
    first = simulate(NautilusSimulator(), a_test(prices))
    plain = simulate(PlainSimulator(), a_test(prices))
    assert first.fills
    assert first.stopped_days
    assert (
        replace(plain, simulator=first.simulator, simulator_version=first.simulator_version)
        == first
    )


def test_another_simulator_gives_the_same_crypto_trades() -> None:
    pair = CryptoPair("ETH", "USDT")
    prices = list(made_up_years(pair, date(2025, 1, 4), date(2025, 1, 12), 3))
    assert len(prices) == 9 * 1440  # Weekends too.
    test = replace(two_year_test(QQQ, 1), instrument=pair, prices=prices)
    first = simulate(NautilusSimulator(), test)
    plain = simulate(PlainSimulator(), test)
    assert first.fills
    assert any(fill.order.quantity % 1 for fill in first.fills)
    assert (
        replace(plain, simulator=first.simulator, simulator_version=first.simulator_version)
        == first
    )


def test_a_rule_that_reads_the_next_minute_is_caught(tmp_path: Path) -> None:
    prices = bars([100, 101, 102, 101, 100, 103, 104] * 5)
    with pytest.raises(PeekingError, match="when later prices were out of reach"):
        simulate(NautilusSimulator(), a_test(prices, rule_from(tmp_path, CHEATS)))


@pytest.mark.parametrize(
    "line", ["import nautilus_trader", "from nautilus_trader.model import Bar"]
)
def test_a_rule_cant_use_the_simulator(tmp_path: Path, line: str) -> None:
    with pytest.raises(RuleError, match="a rule can't use nautilus_trader"):
        rule_from(tmp_path, line)


def test_it_says_where_to_run_when_it_isnt_installed(monkeypatch: pytest.MonkeyPatch) -> None:
    def missing(_: str) -> str:
        raise PackageNotFoundError

    monkeypatch.setattr("trade_engine.adapters.nautilus.version", missing)
    with pytest.raises(SimulatorError, match="make simulate"):
        simulate(NautilusSimulator(), a_test(bars([100])))


def test_the_command_tests_a_rule_on_the_stored_prices(
    alembic_config: Config,
    empty_database: str,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setenv(PRICE_SOURCE, "sample")
    command.upgrade(alembic_config, "head")
    assert main(["simulate", "example"]) == 1
    assert "Run `make download` first" in capsys.readouterr().out
    assert main(["download"]) == 0
    capsys.readouterr()
    shown = []
    for _ in range(2):
        assert main(["simulate", "example"]) == 0
        shown.append(capsys.readouterr().out)
    # Only the result's number differs.
    first, second = (re.sub(r"Result \d+", "Result", text) for text in shown)
    assert first == second
    assert re.search(r"Finished trades +[1-9]", first)
    assert "These prices are made up" in shown[0]
    assert "The account and fees are made-up examples" in shown[0]
    # Nothing that shows how much is in the account.
    assert "10,000" not in shown[0]
    with connect(os.environ) as connection:
        connection.execute("TRUNCATE engine.instrument CASCADE")
