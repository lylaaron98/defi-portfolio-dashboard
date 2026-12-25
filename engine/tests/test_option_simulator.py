"""How a rule that buys calls and puts is tested. SYNTHETIC: every price here is made up."""

from collections.abc import Sequence
from dataclasses import replace
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from simulations import (
    MINUTE,
    NEXT_OPENS,
    OPENS,
    QQQ,
    MadeUpOptions,
    PlainSimulator,
    a_test,
    bar,
    bars,
    option_rule,
    rule_from,
)

from trade_engine.costs import Account, load_account
from trade_engine.fills import Missed
from trade_engine.instruments import Option, OptionType
from trade_engine.option_simulator import simulate_options
from trade_engine.prices import Price
from trade_engine.rule import BuyOption
from trade_engine.rule_files import RuleError
from trade_engine.second_run import PeekingError
from trade_engine.settings import load_settings
from trade_engine.simulator import Result, Settled, SimulatorError, Trader, simulate

CALL, PUT = OptionType.CALL, OptionType.PUT
TODAY = OPENS.date()
LAST_MINUTE = OPENS + 389 * MINUTE
ACCOUNT = load_account(load_settings({}))
# Enough for the made-up daily loss limit not to get in the way.
PATIENT = replace(ACCOUNT, daily_loss_limit=Decimal(5000))

HOLD = "Action.WAIT if minute.holding else BuyOption({}, hold=True)"


def option(strike: int, kind: OptionType = CALL, expiry: date = TODAY) -> Option:
    return Option(QQQ, expiry, Decimal(strike), kind)


def trades(contract: Option, *closes: str | None, first: datetime = OPENS) -> list[Price]:
    """One price a minute. None is a minute when nobody traded."""
    return [
        bar(first + n * MINUTE, close, contract)
        for n, close in enumerate(closes)
        if close is not None
    ]


def run(
    folder: Path,
    answer: str,
    shares: Sequence[Price],
    options: Sequence[Price],
    simulator: PlainSimulator | None = None,
    account: Account = PATIENT,
) -> Result:
    """The result with the narrow gap."""
    test = a_test(
        shares,
        rule_from(folder, option_rule(answer)),
        account,
        options=MadeUpOptions(options),
    )
    return simulate_options(simulator or PlainSimulator(), test)[0]


def bought(result: Result) -> list[str]:
    return [fill.order.instrument.id for fill in result.fills if fill.order.side == "buy"]


# Which contract


def test_a_contract_is_only_picked_once_it_has_traded(tmp_path: Path) -> None:
    # The 500 is nearer the whole time, but it first trades in the third minute. A minute is known
    # when it ends, so the rule can have it from the fourth.
    later, there = option(500), option(501)
    options = [*trades(later, None, None, "2", "2", "2"), *trades(there, "1", "1", "1", "1", "1")]
    shares = bars(["500"] * 5)
    result = run(tmp_path, HOLD.format("CALL"), shares, options)
    assert bought(result) == [there.id]

    waits = "BuyOption(CALL, hold=True) if minute.known_at.minute >= 33 else Action.WAIT"
    assert bought(run(tmp_path, waits, shares, options)) == [later.id]
    waits = waits.replace("33", "32")
    assert bought(run(tmp_path, waits, shares, options)) == [there.id]


def test_nothing_is_bought_before_any_contract_has_traded(tmp_path: Path) -> None:
    options = trades(option(500), None, None, "2")
    result = run(tmp_path, HOLD.format("CALL"), bars(["500"] * 3), options)
    assert not result.fills
    assert [refused.reason for refused in result.refused] == [
        "No contract that had traded by then fits."
    ]


@pytest.mark.parametrize(
    ("answer", "expected"),
    [
        ("CALL", option(500)),
        ("PUT", option(500, PUT)),
        ("CALL, distance=Decimal(2)", option(502)),
        ("PUT, distance=Decimal(2)", option(498, PUT)),
        ("CALL, distance=Decimal(-2)", option(498)),
        ("CALL, days=1", option(500, CALL, date(2026, 1, 6))),
        # Nothing expires in 2 days, so it takes the next one after that.
        ("CALL, days=2", option(500, CALL, date(2026, 1, 9))),
        ("CALL, days=5", None),
        ("CALL, distance=Decimal(4)", None),
        ("CALL, distance=Decimal(4), within=Decimal(3)", option(502)),
    ],
)
def test_the_contract_is_picked_by_expiry_and_distance(
    tmp_path: Path, answer: str, expected: Option | None
) -> None:
    options = [
        price
        for days in (0, 1, 4)
        for strike in (498, 499, 500, 501, 502)
        for kind in OptionType
        for price in trades(option(strike, kind, TODAY + timedelta(days=days)), *["2"] * 3)
    ]
    result = run(tmp_path, HOLD.format(answer), bars(["500.20"] * 3), options)
    assert bought(result) == ([expected.id] if expected else [])


# When it's sold

BUYS_ONCE = """(
            BuyOption(CALL) if minute.known_at.hour == 14 and not minute.holding else Action.WAIT
        )"""


def test_it_is_sold_before_the_session_ends(tmp_path: Path) -> None:
    contract = option(500)
    options = trades(contract, "2", "2", *[None] * 382, "3", "3", "3", "3", "3")
    result = run(tmp_path, BUYS_ONCE, bars(["500"] * 390), options)
    buy, sell = result.fills
    assert buy.minute == OPENS + MINUTE
    # Five minutes before the end, it waits for the next minute's trade.
    assert sell.minute == LAST_MINUTE - 4 * MINUTE
    assert result.held == 0
    assert not result.settled
    assert not result.flags


def test_it_keeps_trying_to_sell_when_nobody_trades(tmp_path: Path) -> None:
    options = trades(option(500), "2", "2", *[None] * 387, "3")
    result = run(tmp_path, BUYS_ONCE, bars(["500"] * 390), options)
    assert result.fills[-1].minute == LAST_MINUTE
    assert len([missed for missed in result.attempts if isinstance(missed, Missed)]) == 4
    assert not result.flags


def test_one_that_cant_be_sold_in_time_is_flagged_and_sold_the_next_day(tmp_path: Path) -> None:
    contract = option(500, expiry=NEXT_OPENS.date())
    options = [
        *trades(contract, "2", "2"),
        *trades(contract, "3", "3", "3", first=NEXT_OPENS),
    ]
    shares = [*bars(["500"] * 390), *bars(["500"] * 3, NEXT_OPENS)]
    result = run(tmp_path, BUYS_ONCE, shares, options)
    assert [flag.reason for flag in result.flags] == [
        "Nobody traded it, so it couldn't be sold in time."
    ]
    assert result.fills[1].order.side == "sell"
    assert result.fills[1].minute == NEXT_OPENS + MINUTE


def test_one_that_cant_be_sold_on_its_last_day_is_settled_and_flagged(tmp_path: Path) -> None:
    result = run(tmp_path, BUYS_ONCE, bars(["501"] * 390), trades(option(501), "2", "2"))
    (settled,) = result.settled
    assert settled.price == 0
    assert [flag.at for flag in result.flags] == [settled.at]


def test_it_isnt_bought_when_there_is_no_time_left_to_sell_it(tmp_path: Path) -> None:
    shares = [bar(LAST_MINUTE - n * MINUTE, 500) for n in range(5, -1, -1)]
    options = [bar(price.starts_at, 2, option(500)) for price in shares]
    result = run(tmp_path, "BuyOption(CALL)", shares, options)
    assert not result.fills
    assert [refused.reason for refused in result.refused] == ["The session was about to end."]


def test_the_loss_limit_sells_one_the_rule_is_holding(tmp_path: Path) -> None:
    # Down 102 from the price and 3.73 from the cost of buying it, which is over the limit of 100.
    options = trades(option(500), "2", "2", "1", "1", "1")
    result = run(tmp_path, HOLD.format("CALL"), bars(["500"] * 5), options, account=ACCOUNT)
    assert [fill.minute for fill in result.fills] == [OPENS + MINUTE, OPENS + 3 * MINUTE]
    assert result.stopped_days == (TODAY,)


# What can't be known


def test_a_position_with_no_later_trades_is_flagged_and_never_valued(tmp_path: Path) -> None:
    contract = option(500, expiry=TODAY + timedelta(days=4))
    result = run(tmp_path, HOLD.format("CALL"), bars(["500"] * 5), trades(contract, "2", "2", "9"))
    assert result.contract == contract
    assert result.held == 1
    assert (result.last_price, result.profit) == (None, None)
    (flag,) = result.flags
    assert flag.reason == "Nobody traded it after 2026-01-05 14:33 UTC, so its value isn't known."


def test_a_position_that_traded_in_the_last_minute_counts_at_that_price(tmp_path: Path) -> None:
    contract = option(500, expiry=TODAY + timedelta(days=4))
    result = run(tmp_path, HOLD.format("CALL"), bars(["500"] * 3), trades(contract, "2", "2", "3"))
    # Bought at 2.01 with 2.73 in fees, and worth 300.
    assert result.profit == Decimal("96.27")
    assert not result.flags


def test_one_that_expires_on_a_missing_day_is_flagged_and_never_settled(tmp_path: Path) -> None:
    contract = option(500, expiry=NEXT_OPENS.date())
    shares = [*bars(["500"] * 390), *bars(["510"] * 3, OPENS + timedelta(days=2))]
    result = run(tmp_path, HOLD.format("CALL"), shares, trades(contract, *["2"] * 390))
    assert (result.settled, result.profit) == ((), None)
    (flag,) = result.flags
    assert "expired on a day that couldn't be used" in flag.reason


def test_the_largest_trade_holds_at_the_price_it_fills_at(tmp_path: Path) -> None:
    options = trades(option(500), "2", "26")
    result = run(tmp_path, "BuyOption(CALL)", bars(["500"] * 2), options)
    missed = result.attempts[0]
    assert isinstance(missed, Missed)
    assert missed.reason == "It had gone above the largest trade allowed."


# What a rule can answer


@pytest.mark.parametrize(
    ("answer", "problem"),
    [
        ("Action.BUY", "has to answer BuyOption, SELL or WAIT"),
        ("None", "has to answer BuyOption, SELL or WAIT"),
        ("BuyOption('C')", "needs OptionType.CALL"),
        ("BuyOption(CALL, days=-1)", "whole number"),
        ("BuyOption(CALL, distance=1.5)", "distance has to be a Decimal"),
        ("BuyOption(CALL, within=Decimal(-1))", "can't be below zero"),
        ("BuyOption(CALL, hold=1)", "True or False"),
    ],
)
def test_a_wrong_answer_is_explained(tmp_path: Path, answer: str, problem: str) -> None:
    with pytest.raises(RuleError, match=problem):
        run(tmp_path, answer, bars(["500"]), [])


def test_shares_and_options_arent_mixed_up(tmp_path: Path) -> None:
    text = option_rule("BuyOption(CALL)")
    rule = rule_from(tmp_path, text)
    with pytest.raises(SimulatorError, match="trades options, so"):
        simulate(PlainSimulator(), a_test(bars(["500"]), rule))
    with pytest.raises(SimulatorError, match="no option prices"):
        simulate_options(PlainSimulator(), a_test(bars(["500"]), rule))
    with pytest.raises(SimulatorError, match="trades shares, so"):
        simulate_options(PlainSimulator(), a_test(bars(["500"]), options=MadeUpOptions([])))
    rule = rule_from(tmp_path, text.replace("trades_options = True", ""))
    with pytest.raises(RuleError, match="needs `trades_options = True`"):
        simulate(PlainSimulator(), a_test(bars(["500"]), rule))


def test_a_rule_that_picks_its_option_by_reading_ahead_is_caught(tmp_path: Path) -> None:
    text = (
        option_rule("self.peek(minute)")
        + """
    def peek(self, minute: Minute) -> Answer:
        try:
            raise ValueError
        except ValueError as error:
            frame = error.__traceback__.tb_frame
        while frame:
            coming = getattr(frame.f_locals.get("self"), "coming", None)
            if coming:
                return BuyOption(CALL if coming[0].close > minute.close else PUT)
            frame = frame.f_back
        return BuyOption(PUT)
"""
    )
    test = a_test(
        bars(["500", "501", "502", "503"]), rule_from(tmp_path, text), options=MadeUpOptions([])
    )
    with pytest.raises(PeekingError, match="when later prices were out of reach"):
        simulate_options(PlainSimulator(), test)


def test_the_answer_compares_by_what_it_says() -> None:
    assert BuyOption(CALL) == BuyOption(CALL)
    assert BuyOption(CALL) != BuyOption(CALL, days=1)


# Simulators that can't be trusted


class SettlesWrong(PlainSimulator):
    def settle(self, settled: Settled, price: Price, trader: Trader) -> None:
        trader.was_settled(settled.price + Decimal("0.01"), settled.quantity)


class ForgetsToSettle(PlainSimulator):
    def settle(self, settled: Settled, price: Price, trader: Trader) -> None: ...


@pytest.mark.parametrize(
    ("wrong", "problem"),
    [(SettlesWrong(), "but should be"), (ForgetsToSettle(), "didn't settle")],
)
def test_a_wrong_settlement_is_refused(tmp_path: Path, wrong: PlainSimulator, problem: str) -> None:
    shares = [*bars(["500"] * 2), bar(LAST_MINUTE, 503)]
    with pytest.raises(SimulatorError, match=problem):
        run(tmp_path, HOLD.format("CALL"), shares, trades(option(500), "2", "2"), wrong)
