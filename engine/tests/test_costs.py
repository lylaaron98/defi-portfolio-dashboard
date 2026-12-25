"""Fees and settings, checked against sums worked out by hand. SYNTHETIC: all made up."""

from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from trade_engine.__main__ import main
from trade_engine.costs import (
    CostError,
    Costs,
    FeeRule,
    GapSize,
    Side,
    load_account,
    load_costs,
    total,
)
from trade_engine.instruments import CryptoPair, Instrument, Option, OptionType, Pool, Share
from trade_engine.private import EXAMPLES
from trade_engine.settings import PRIVATE_DIR, SettingsError, load_settings

SHARE = Share("TEST")
PAIR = CryptoPair("ETH", "USDT")
OPTION = Option(SHARE, date(2030, 1, 18), Decimal(500), OptionType.CALL)


@pytest.fixture
def example() -> Costs:
    return load_costs(load_settings({}))


@pytest.mark.parametrize(
    ("instrument", "side", "quantity", "price", "expected"),
    [
        # 100 x 0.01 is under the 2.00 minimum. 2.00 + 8% tax.
        (SHARE, Side.BUY, 100, "500", "2.16"),
        # 1,000 x 0.01 = 10.00, + 8% = 10.80. Selling adds 500,000 x 0.00001 = 5.00.
        (SHARE, Side.BUY, 1000, "500", "10.80"),
        (SHARE, Side.SELL, 1000, "500", "15.80"),
        # 3% of 10.00 is 0.30, but the minimum wins. The regulator's 0.0001 becomes its 0.01.
        (SHARE, Side.SELL, 1, "10", "2.17"),
        # 5 x 0.80 = 4.00, + 0.50 = 4.50, + 8% = 4.86, + 5 x 0.03 = 5.01.
        (OPTION, Side.BUY, 5, "2", "5.01"),
        # Cheap contracts: 10 x 0.40 = 4.00, + 0.50, + 8% = 4.86, + 0.30 = 5.16.
        (OPTION, Side.SELL, 10, "0.09", "5.16"),
        # From exactly 0.10 it's the higher rate: 8.00 + 0.50, + 8% = 9.18, + 0.30.
        (OPTION, Side.SELL, 10, "0.10", "9.48"),
    ],
)
def test_fees_match_sums_worked_out_by_hand(
    example: Costs, instrument: Instrument, side: Side, quantity: int, price: str, expected: str
) -> None:
    assert total(example.fees(instrument, side, Decimal(quantity), Decimal(price))) == Decimal(
        expected
    )


def test_each_fee_and_the_tax_has_its_own_line(example: Costs) -> None:
    fees = example.fees(OPTION, Side.BUY, Decimal(5), Decimal(2))
    assert [(fee.name, fee.amount) for fee in fees] == [
        ("Commission", Decimal(4)),
        ("Platform fee", Decimal("0.5")),
        ("Clearing fee", Decimal("0.15")),
        ("Tax on fees", Decimal("0.36")),
    ]


def test_a_fee_stops_at_its_maximum() -> None:
    rule = FeeRule(name="x", per="share", rate=Decimal(1), maximum=Decimal(9))
    assert rule.amount(Side.BUY, Decimal(100), Decimal(5), Decimal(500)) == 9


def test_a_dollar_fee_on_an_option_counts_all_100_shares() -> None:
    settings = load_settings({})
    costs = load_costs(settings)
    rule = FeeRule(name="x", per="dollar", rate=Decimal("0.01"))
    costs = Costs(
        share_fees=(),
        option_fees=(rule,),
        share_gap=costs.share_gap,
        narrow_option_gap=costs.narrow_option_gap,
        wide_option_gap=costs.wide_option_gap,
        tax_percent=Decimal(0),
    )
    assert total(costs.fees(OPTION, Side.BUY, Decimal(3), Decimal(2))) == 6


def test_part_of_a_cent_is_rounded_up(example: Costs) -> None:
    # 201 x 0.01 = 2.01, + 8% = 2.1708.
    assert total(example.fees(SHARE, Side.BUY, Decimal(201), Decimal(500))) == Decimal("2.18")


def test_a_gap_is_the_amount_or_the_percentage_whichever_is_more(example: Costs) -> None:
    narrow, wide = (example.gap(OPTION, size) for size in (GapSize.NARROW, GapSize.WIDE))
    assert (narrow.around(Decimal(1)), narrow.around(Decimal(10))) == (
        Decimal("0.02"),
        Decimal("0.1"),
    )
    assert (wide.around(Decimal(1)), wide.around(Decimal(10))) == (Decimal("0.1"), Decimal("0.6"))


def test_options_need_a_named_gap_and_shares_have_one(example: Costs) -> None:
    with pytest.raises(CostError, match="narrow or the wide"):
        example.gap(OPTION, GapSize.ASSUMED)
    assert {example.gap(SHARE, size) for size in GapSize} == {example.share_gap}


def test_crypto_costs_match_sums_worked_out_by_hand(example: Costs) -> None:
    # 0.5 x 3,000 = 1,500, x 0.002 = 3.00. The gap is 0.02% of 3,000.
    assert total(example.fees(PAIR, Side.BUY, Decimal("0.5"), Decimal(3000))) == Decimal(3)
    assert example.gap(PAIR, GapSize.ASSUMED).around(Decimal(3000)) == Decimal("0.6")


def test_crypto_is_refused_until_it_has_costs(tmp_path: Path) -> None:
    text = (EXAMPLES / "costs.toml").read_text(encoding="utf-8")
    gap = text[text.index("[gap.crypto]") : text.index("# Every option test runs twice")]
    fee = text[text.index("[[crypto_fee]]") :]
    without = text.replace(gap, "").replace(fee, "")
    (tmp_path / "costs.toml").write_text(without, encoding="utf-8")
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    costs = load_costs(settings)
    with pytest.raises(CostError, match="has no crypto costs"):
        costs.gap(PAIR, GapSize.ASSUMED)
    with pytest.raises(CostError, match="has no crypto costs"):
        costs.fees(PAIR, Side.BUY, Decimal(1), Decimal(1))
    # One without the other is a mistake.
    for half, missing in ((gap, "crypto_fee"), (fee, "crypto")):
        (tmp_path / "costs.toml").write_text(text.replace(fee if half == gap else gap, ""))
        with pytest.raises(SettingsError, match=f"no '{missing}'"):
            load_costs(settings)


def test_a_pool_has_no_costs(example: Costs) -> None:
    pool = Pool(1, "0x" + "1" * 40)
    with pytest.raises(CostError, match="only for shares, options and crypto pairs"):
        example.gap(pool, GapSize.ASSUMED)
    with pytest.raises(CostError, match="only for shares, options and crypto pairs"):
        example.fees(pool, Side.BUY, Decimal(1), Decimal(1))


def _with(folder: Path, name: str, old: str, new: str) -> dict[str, str]:
    text = (EXAMPLES / name).read_text(encoding="utf-8")
    assert old in text
    (folder / name).write_text(text.replace(old, new, 1), encoding="utf-8")
    return {PRIVATE_DIR: str(folder)}


@pytest.mark.parametrize(
    ("old", "new", "problem"),
    [
        ("tax_percent = 8", "", "no 'tax_percent'"),
        ("rate = 0.01", 'rate = "0.01"', "'rate' has to be a number"),
        ("rate = 0.01", "rate = true", "'rate' has to be a number"),
        ("rate = 0.01", "rate = -98.7", "'rate' has to be zero or more"),
        ("rate = 0.01", "rate = nan", "'rate' has to be zero or more"),
        ("minimum = 2", "minimun = 2", "'minimun', which isn't a setting"),
        ('per = "share"', 'per = "contract"', "has to be one of: share, order, dollar"),
        ('side = "sell"', 'side = "sold"', "has to be one of: buy, sell"),
        ("\ntaxed = true", '\ntaxed = "yes"', "has to be true or false"),
        ("amount = 0.10", "amount = 0.01", "narrow option gap is wider"),
        ("[gap.share]", "[gap.shares]", "no 'share'"),
        ("[gap.option.wide]", "[gap.option.widest]", "no 'wide'"),
        ("tax_percent = 8", "tax_percent = ", "can't be read"),
    ],
)
def test_a_mistake_in_the_file_is_named(tmp_path: Path, old: str, new: str, problem: str) -> None:
    env = _with(tmp_path, "costs.toml", old, new)
    with pytest.raises(SettingsError, match=problem) as raised:
        load_costs(load_settings(env))
    assert "98.7" not in str(raised.value), "The owner's figures are private"


def test_the_owners_figures_are_used_exactly_as_written(tmp_path: Path) -> None:
    env = _with(tmp_path, "costs.toml", "rate = 0.01", "rate = 0.0000206")
    assert load_costs(load_settings(env)).share_fees[0].rate == Decimal("0.0000206")


def test_the_account_is_read_and_has_to_be_in_dollars(tmp_path: Path) -> None:
    assert load_account(load_settings({})).starting_cash == 10000
    env = _with(tmp_path, "account.toml", "USD", "SGD")
    with pytest.raises(SettingsError, match="has to be USD"):
        load_account(load_settings(env))


@pytest.mark.parametrize(
    "name", ["starting_cash", "trade_size", "largest_trade", "daily_loss_limit"]
)
def test_every_account_amount_has_to_be_there_and_above_zero(tmp_path: Path, name: str) -> None:
    for replacement, problem in ((f"{name} = 0\n#", "more than zero"), ("#", f"no '{name}'")):
        env = _with(tmp_path, "account.toml", f"\n{name} =", f"\n{replacement}")
        with pytest.raises(SettingsError, match=problem):
            load_account(load_settings(env))


def test_an_account_number_is_refused_without_showing_it(tmp_path: Path) -> None:
    env = _with(tmp_path, "account.toml", "currency", "number = 12345\ncurrency")
    with pytest.raises(SettingsError, match="'number', which isn't a setting") as raised:
        load_account(load_settings(env))
    assert "12345" not in str(raised.value)


def test_check_costs_shows_the_gap_and_fees_apart(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["check-costs"]) == 0
    shown = capsys.readouterr().out
    assert "made-up examples" in shown
    assert "narrow gap of 0.02:\n  The gap costs 1.00 each way\n  Fees to buy: 2.73\n" in shown
    assert "wide gap of 0.12:\n  The gap costs 6.00 each way\n" in shown


def test_check_costs_never_shows_the_starting_cash(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    env = _with(tmp_path, "account.toml", "10000", "98765")
    _with(tmp_path, "costs.toml", "SYNTHETIC", "SYNTHETIC")
    monkeypatch.setenv(PRIVATE_DIR, env[PRIVATE_DIR])
    assert main(["check-costs"]) == 0
    assert "98765" not in capsys.readouterr().out
