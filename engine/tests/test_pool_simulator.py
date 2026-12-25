"""Swaps and pool positions, checked against Uniswap's examples and sums worked out by hand.

SYNTHETIC: every pool and price is made up, apart from the pools' names.
"""

from collections.abc import Iterator
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import psycopg
import pytest

from trade_engine import __main__ as commands
from trade_engine.costs import NetworkFees, load_network_fees
from trade_engine.instruments import Pool, Token
from trade_engine.pool_simulator import (
    PoolError,
    impermanent_loss,
    simulate_position,
    simulate_swap,
)
from trade_engine.pools import ALL_PRICES, PoolDetails, PoolMinute, save_minutes, save_pools
from trade_engine.settings import PRIVATE_DIR, SettingsError, load_settings

JAN_1 = datetime(2026, 1, 1, tzinfo=UTC)
FEES = NetworkFees(Decimal(1), Decimal(20))
FREE = NetworkFees(Decimal(0), Decimal(0))
SIMPLE = PoolDetails(
    pool=Pool(1, "0x" + "a" * 40),
    source="sample",
    base=Token(1, "0x" + "b" * 40),
    base_name="ETH",
    quote=Token(1, "0x" + "c" * 40),
    quote_name="USDC",
    exchange="SYNTHETIC",
    type=ALL_PRICES,
    fee=Decimal("0.003"),
)


def minute(base: str, quote: str, growth: str = "1", after: timedelta = timedelta()) -> PoolMinute:
    return PoolMinute(
        pool=SIMPLE.pool,
        source=SIMPLE.source,
        starts_at=JAN_1 + after,
        base_held=Decimal(base),
        quote_held=Decimal(quote),
        growth=Decimal(growth),
    )


@pytest.mark.parametrize(
    ("times", "percent"),
    [
        ("1.25", "0.6"),
        ("1.5", "2.0"),
        ("1.75", "3.8"),
        ("2", "5.7"),
        ("3", "13.4"),
        ("4", "20.0"),
        ("5", "25.5"),
    ],
)
def test_impermanent_loss_matches_uniswaps_own_list(times: str, percent: str) -> None:
    change = Decimal(times)
    for each in (change, 1 / change):  # Uniswap: the same whether the price rises or falls.
        assert round(-100 * impermanent_loss(each), 1) == Decimal(percent)


def test_a_position_matches_uniswaps_worked_example() -> None:
    """1 ETH and 100 DAI in a pool of 100 and 10,000, and then ETH goes from 100 to 120."""
    # The example's 1% counts the position as part of the pool, so the others have 99 and 9,900.
    before, after = minute("99", "9900"), minute("90.3742", "10844.9066")
    found = simulate_position(SIMPLE, [before, after], Decimal(200), FREE)
    assert found.share == Decimal("0.01")
    assert round(found.held, 2) == 220
    assert round(found.held + found.impermanent_loss, 2) == Decimal("219.09")
    assert round(found.against_holding.low, 2) == Decimal("-0.91")
    assert found.fees_earned == 0


def test_fees_are_shared_with_everyone_else_in_the_pool() -> None:
    # The pool earns 1% twice, and the position is half of it at first.
    minutes = [minute("10", "1000"), *[minute("10", "1000", "1.01")] * 2]
    found = simulate_position(SIMPLE, minutes, Decimal(2000), FREE)
    first = Decimal(2000) * Decimal("1.005")
    second = first * (1 + Decimal("0.01") * 2000 / (2000 + first))
    assert found.fees_earned == pytest.approx(second - 2000)
    assert found.impermanent_loss == 0
    # The minute it goes in after was before its time.
    early = [replace(minutes[0], growth=Decimal(2)), *minutes[1:]]
    assert simulate_position(SIMPLE, early, Decimal(2000), FREE).fees_earned == found.fees_earned


def test_a_position_pays_the_network_at_each_ends_price() -> None:
    minutes = [minute("1000", "100000"), minute("500", "200000", "1.01")]
    found = simulate_position(SIMPLE, minutes, Decimal(1000), FEES)
    # 256,000 gas at 100 dollars an ETH and 276,000 at 400, for one gwei each.
    low = (Decimal(256_000) * 100 + Decimal(276_000) * 400) / 10**9
    assert (found.network.low, found.network.high) == (low, 20 * low)
    assert found.price_change == 4
    assert found.against_holding.low == found.fees_earned + found.impermanent_loss - low
    assert found.against_holding.high < found.against_holding.low


def test_every_cost_of_a_swap_adds_up() -> None:
    swap = simulate_swap(SIMPLE, minute("1000", "100000"), Decimal(1000), FEES)
    # 997 dollars reach the pool: 1000 * 997 / (100000 + 997) coins come out.
    assert swap.received == pytest.approx(Decimal(1000 * 997) / 100_997)
    assert swap.pool_fee == 3
    assert swap.worse_price == pytest.approx(997 - Decimal(100) * 1000 * 997 / 100_997)
    assert swap.network.low == Decimal(191_000) * 100 / 10**9
    lost = 1000 - swap.received * 100
    assert swap.cost.low == pytest.approx(lost + swap.network.low)
    assert swap.cost.high == pytest.approx(lost + 20 * swap.network.low)


def test_selling_costs_the_same_as_buying_apart_from_the_network() -> None:
    pool = minute("1000", "100000")
    buy = simulate_swap(SIMPLE, pool, Decimal(1000), FEES)
    sell = simulate_swap(SIMPLE, pool, Decimal(1000), FEES, selling=True)
    assert sell.received == pytest.approx(buy.received * 100)
    assert sell.worse_price == pytest.approx(buy.worse_price)
    assert sell.network.low < buy.network.low  # ETH needs no approval.


def test_a_bigger_swap_gets_a_worse_price() -> None:
    pool = minute("1000", "100000")
    parts = [
        simulate_swap(SIMPLE, pool, Decimal(size), FEES).worse_price / size
        for size in (100, 1000, 10_000, 100_000)
    ]
    assert parts == sorted(parts)
    assert parts[0] < Decimal("0.002")
    assert parts[-1] > Decimal("0.4")


@pytest.mark.parametrize(
    ("change", "dollars", "problem"),
    [
        ({"type": "concentrated liquidity"}, "10", "all prices"),
        ({"base_name": "WBTC"}, "10", "isn't ETH"),
        ({"quote_name": "DOGE"}, "10", "isn't ETH"),
        ({}, "0", "above zero"),
        ({}, "NaN", "above zero"),
    ],
)
def test_what_cannot_be_simulated_is_refused(
    change: dict[str, str], dollars: str, problem: str
) -> None:
    details = replace(SIMPLE, **change)  # type: ignore[arg-type]
    pool = minute("1000", "100000")
    with pytest.raises(PoolError, match=problem):
        simulate_swap(details, pool, Decimal(dollars), FEES)
    with pytest.raises(PoolError, match=problem):
        simulate_position(details, [pool, pool], Decimal(dollars), FEES)


def test_a_position_needs_a_start_and_an_end() -> None:
    with pytest.raises(PoolError, match="two minutes"):
        simulate_position(SIMPLE, [minute("1", "100")], Decimal(10), FEES)
    with pytest.raises(PoolError, match="above zero"):
        impermanent_loss(Decimal(0))


def test_the_network_fee_settings(tmp_path: Path) -> None:
    assert load_network_fees(load_settings({})).low < load_network_fees(load_settings({})).high
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    file = tmp_path / "network.toml"
    for text, problem in (
        ("low_gwei = 2\nhigh_gwei = 1", "above the high one"),
        ("low_gwei = 0\nhigh_gwei = 1", "more than zero"),
        ("low_gwei = 1", "no 'high_gwei'"),
        ("low_gwei = 1\nhigh_gwei = 2\nmiddle = 1", "isn't a setting"),
    ):
        file.write_text(text)
        with pytest.raises(SettingsError, match=problem):
            load_network_fees(settings)


@pytest.fixture
def stored(
    hosted_and_local: tuple[psycopg.Connection, psycopg.Connection],
) -> Iterator[psycopg.Connection]:
    """Three days of a pool, with the middle one still to download."""
    _, local = hosted_and_local
    save_pools(local, [SIMPLE, replace(SIMPLE, pool=Pool(1, "0x" + "d" * 40), type="other")])
    hours = (1, 13, 49, 61)
    save_minutes(
        local,
        [
            minute("1000", str(100_000 + 100 * hour), "1.0001", timedelta(hours=hour))
            for hour in hours
        ],
    )
    for day in (1, 3):
        finish(local, date(2026, 1, day))
    yield local


def finish(connection: psycopg.Connection, day: date) -> None:
    connection.execute(
        "INSERT INTO engine.download (source, instrument_id, seconds, covers_from, covers_to,"
        " status, finished_at) SELECT 'sample', id, 60, %s::date, %s::date, 'done', now()"
        " FROM engine.instrument WHERE name = %s",
        (day, day + timedelta(days=1), SIMPLE.pool.id),
    )


def test_a_position_with_a_day_missing_is_refused(
    stored: psycopg.Connection, capsys: pytest.CaptureFixture[str]
) -> None:
    assert commands.main(["simulate-position"]) == 1
    assert "2026-01-02 isn't downloaded" in capsys.readouterr().err
    one_day = ["simulate-position", "--from", "2026-01-03", "--to", "2026-01-03"]
    assert commands.main(one_day) == 0
    assert "2026-01-03 01:00 to 2026-01-03 13:00" in capsys.readouterr().out
    finish(stored, date(2026, 1, 2))
    assert commands.main(["simulate-position"]) == 0
    shown = capsys.readouterr().out
    assert "2026-01-01 01:00 to 2026-01-03 13:00" in shown


@pytest.mark.usefixtures("stored")
def test_every_result_shows_what_the_plan_asks_for(capsys: pytest.CaptureFixture[str]) -> None:
    position = ["simulate-position", "--from", "2026-01-03", "--dollars", "5000", "50"]
    # The dates run to the last stored trade.
    assert commands.main([*position, "--pool", "ETH/USDC"]) == 0
    shown = capsys.readouterr().out
    results = shown.split("ESTIMATE: ")[1:]
    assert len(results) == 2
    for result in results:
        for part in (
            "Low network fee",
            "High network fee",
            "Fees earned",
            "Impermanent loss",
            "Network costs",
            "Difference from holding",
            "too short to say",
        ):
            assert part in result
    assert "enough to change how others trade" in results[0]
    assert "enough to change how others trade" not in results[1]

    assert commands.main(["simulate-swap", "--sell", "--at", "2026-01-02"]) == 0
    shown = capsys.readouterr().out
    assert shown.startswith("ESTIMATE: ETH for USDC")
    assert "2026-01-03 01:00" in shown
    assert shown.count("Worse price for its size") == 4


@pytest.mark.usefixtures("stored")
@pytest.mark.parametrize(
    ("arguments", "problem"),
    [
        (["simulate-position", "--pool", "ETH/DOGE"], "Choose from ETH/USDC"),
        (["simulate-position", "--from", "2027-01-01"], "two minutes"),
        (["simulate-swap", "--at", "2027-01-01"], "No ETH/USDC trades"),
    ],
)
def test_a_question_with_no_answer_says_why(
    arguments: list[str], problem: str, capsys: pytest.CaptureFixture[str]
) -> None:
    assert commands.main(arguments) == 1
    assert problem in capsys.readouterr().err


@pytest.mark.usefixtures("hosted_and_local")
def test_with_no_simple_pool_it_says_what_to_do(capsys: pytest.CaptureFixture[str]) -> None:
    assert commands.main(["simulate-swap"]) == 1
    assert "No simple pools are stored" in capsys.readouterr().err
