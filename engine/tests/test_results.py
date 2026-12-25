"""Saved results: what they add up to, and what each figure comes from. SYNTHETIC only."""

import os
from collections.abc import Iterator, Sequence
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from simulations import (
    MINUTE,
    NEXT_OPENS,
    OPENS,
    QQQ,
    SPY,
    MadeUpOptions,
    PlainSimulator,
    a_test,
    bar,
    bars,
    option_rule,
    rule_from,
)

from trade_engine import __main__ as commands
from trade_engine.adapters import PRICE_SOURCE
from trade_engine.costs import load_account
from trade_engine.database import Databases, connect
from trade_engine.final_check import Part, split_dates
from trade_engine.instruments import CryptoPair, Option, OptionType
from trade_engine.option_simulator import simulate_options
from trade_engine.price_store import save_prices
from trade_engine.prices import Price
from trade_engine.result_report import check_lines, compare, describe_test, trade_lines
from trade_engine.result_store import (
    Saved,
    Uses,
    list_tests,
    load_test,
    moments_used,
    save_test,
    settled_with,
    stored_closes,
    trust_in,
    uses,
)
from trade_engine.results import NoteKind, Run, positions, record, totals
from trade_engine.settings import load_settings
from trade_engine.simulator import SimulatorError, Test, simulate
from trade_engine.usable_days import LeftOut

TODAY = OPENS.date()
LATER = (date(2026, 2, 2), date(2026, 2, 3))
ACCOUNT = load_account(load_settings({}))
PATIENT = replace(ACCOUNT, daily_loss_limit=Decimal(5000))

# Buys after a minute at 100 and sells after one at 200.
BY_PRICE = """
from trade_engine.rule import Action, Minute, Rule

class Mine(Rule):
    def decide(self, minute: Minute) -> Action:
        if minute.close == 100:
            return Action.BUY
        return Action.SELL if minute.close == 200 else Action.WAIT
"""


def share_run(
    folder: Path,
    prices: Sequence[Price],
    part: Part = Part.PRACTICE,
    final: tuple[date, date] = LATER,
    left_out: Sequence[LeftOut] = (),
) -> Run:
    test = a_test(prices, rule_from(folder, BY_PRICE), PATIENT)
    return record(simulate(PlainSimulator(), test), test, part, final, left_out)


# 20 shares each time. A buy costs 0.01 more than the last trade and a sale earns 0.01 less. Buying
# costs 2.16 in fees. Selling adds 0.00001 of its value, rounded up to a cent with the rest.
#   Day 1: 101.01 to 111.99, so 219.60 - 2.16 - (2.16 + 0.0224 = 2.19) = 215.25
#          101.01 to  97.99, so -60.40 - 2.16 - (2.16 + 0.0196 = 2.18) = -64.74
#   Day 2: 101.01 to 100.99, so  -0.40 - 2.16 - (2.16 + 0.0202 = 2.19) = -4.75
TWO_DAYS = [
    *bars([100, 101, 200, 112, 100, 101, 200, 98]),
    *bars([100, 101, 200, 101], NEXT_OPENS),
]


def test_the_totals_match_ones_worked_out_by_hand(tmp_path: Path) -> None:
    run = share_run(tmp_path, TWO_DAYS)
    assert [position.gain for position in positions(run)] == [
        Decimal("215.25"),
        Decimal("-64.74"),
        Decimal("-4.75"),
    ]
    found = totals(run)
    assert found.profit == Decimal("145.76")
    assert (found.trades, found.won, found.lost) == (3, 1, 2)
    assert found.win_rate is not None
    assert round(found.win_rate) == 33
    assert found.average_gain == Decimal("215.25")
    assert found.average_loss == Decimal("34.745")
    assert found.fees == Decimal("13.04")
    assert found.gap_cost == 6 * Decimal("0.20")
    # It was up 215.25 after the first sale. The day before's end is what a day is measured from.
    assert (found.worst_day, found.worst_day_change) == (NEXT_OPENS.date(), Decimal("-4.75"))


def test_the_largest_fall_counts_what_happened_while_it_was_held(tmp_path: Path) -> None:
    # At 200 the 20 shares are up 99 each, and they're sold at 112. Nothing that only looks at
    # finished trades would see the fall between.
    found = totals(share_run(tmp_path, bars([100, 101, 200, 112])))
    # Highest: 20 x (200 - 101.01) - 2.16 = 1,977.64. In the end: 215.25.
    assert found.largest_fall == Decimal("1977.64") - Decimal("215.25")
    assert found.profit == Decimal("215.25")


def test_what_is_still_held_counts_in_the_profit_and_not_as_a_trade(tmp_path: Path) -> None:
    run = share_run(tmp_path, bars([100, 101, 103]))
    found = totals(run)
    assert found.trades == 0
    assert found.win_rate is None
    assert found.profit == 20 * (Decimal(103) - Decimal("101.01")) - Decimal("2.16")
    assert run.last_price == 103


def test_a_result_that_doesnt_add_up_is_refused(tmp_path: Path) -> None:
    test = a_test(TWO_DAYS, rule_from(tmp_path, BY_PRICE), PATIENT)
    result = simulate(PlainSimulator(), test)
    with pytest.raises(SimulatorError, match=r"add up to 145\.76"):
        record(replace(result, cash=result.cash + 1), test, Part.PRACTICE, LATER)
    run = share_run(tmp_path, TWO_DAYS)
    with pytest.raises(SimulatorError, match="two purchases"):
        totals(replace(run, trades=(run.trades[0], *run.trades)))
    with pytest.raises(SimulatorError, match="doesn't match what was held"):
        totals(replace(run, trades=run.trades[1:]))


# Options, with both gaps


def option_runs(folder: Path) -> tuple[list[Run], list[Price]]:
    """One contract that expires worth 3.25, as worked out in the simulator's own option tests."""
    contract = Option(QQQ, TODAY, Decimal(500), OptionType.CALL)
    shares = [*bars([500, 500]), bar(OPENS + 389 * MINUTE, "503.25")]
    options = [bar(OPENS + n * MINUTE, 2, contract) for n in range(2)]
    rule = rule_from(
        folder, option_rule("Action.WAIT if minute.holding else BuyOption(CALL, hold=True)")
    )
    test = a_test(shares, rule, PATIENT, options=MadeUpOptions(options))
    results = simulate_options(PlainSimulator(), test)
    return [record(result, test, Part.PRACTICE, LATER) for result in results], [*shares, *options]


def show(connection: psycopg.Connection, number: int) -> str:
    tested = load_test(connection, number)
    trusts = trust_in(connection, [saved for saved, _ in tested])
    return "\n".join(describe_test(tested, uses(connection, tested[0][0].about), trusts))


def listed(connection: psycopg.Connection) -> list[str]:
    found = list_tests(connection)
    return list(compare(found, trust_in(connection, found)))


def test_options_show_both_gaps_side_by_side_as_estimates(
    tmp_path: Path, database: psycopg.Connection
) -> None:
    runs, _ = option_runs(tmp_path)
    assert [totals(run).profit for run in runs] == [Decimal("121.27"), Decimal("116.27")]
    shown = show(database, save_test(database, runs))
    assert "Both are estimates" in shown
    lines = {line[:28].strip(): line[28:].split() for line in shown.splitlines()}
    assert lines["Profit after fees and gap"] == ["121.27", "116.27"]
    assert lines["Held to expiry"] == ["1", "1"]
    assert lines["Finished trades"] == ["1", "1"]
    # In the list they're next to each other, under one heading.
    lines_listed = listed(database)
    assert "Both are estimates, because the real gap isn't known." in lines_listed[2]
    assert ("narrow" in lines_listed[4], "wide" in lines_listed[5]) == (True, True)


def test_shares_have_one_gap(tmp_path: Path, database: psycopg.Connection) -> None:
    shown = show(database, save_test(database, [share_run(tmp_path, TWO_DAYS)]))
    assert "estimates" not in shown
    assert "Assumed gap" in shown


# Saving


def test_a_saved_result_comes_back_exactly_the_same(
    tmp_path: Path, database: psycopg.Connection
) -> None:
    # Missed, refused, left out and still holding.
    prices = bars([100, 101, 200, 112, 100, 101])
    del prices[3]
    left_out = [LeftOut(NEXT_OPENS.date(), NEXT_OPENS, "SYNTHETIC")]
    share = share_run(tmp_path, prices, left_out=left_out)
    assert {note.kind for note in share.notes} == {NoteKind.MISSED, NoteKind.LEFT_OUT}
    options, _ = option_runs(tmp_path)
    for runs in ([share], options):
        number = save_test(database, runs)
        loaded = load_test(database, number)
        assert [run for _, run in loaded] == runs
        assert {saved.number for saved, _ in loaded} == {number}
        for saved, run in loaded:
            assert (saved.about, saved.totals) == (run.about, totals(run))
    # Only the first of a pair has the test's number.
    assert load_test(database, number + 1) == []


def test_a_test_is_saved_whole_or_not_at_all(tmp_path: Path, database: psycopg.Connection) -> None:
    runs, _ = option_runs(tmp_path)
    wrong = replace(runs[1], days=(*runs[1].days, runs[1].days[0]))
    with pytest.raises(psycopg.errors.UniqueViolation):
        save_test(database, [runs[0], wrong])
    assert list_tests(database) == []


# Tracing


def test_each_price_a_result_used_is_found_and_a_change_is_noticed(
    tmp_path: Path, database: psycopg.Connection
) -> None:
    databases = Databases(database, database)
    for runs, prices in ((option_runs(tmp_path)), ([share_run(tmp_path, TWO_DAYS)], TWO_DAYS)):
        save_prices(database, prices)
        tested = load_test(database, save_test(database, runs))
        wanted = {
            moment for _, run in tested for moment in (*moments_used(run), *settled_with(run))
        }
        closes = stored_closes(databases, "sample", wanted)
        assert set(closes) == wanted
        assert check_lines(tested, closes) == []

    (saved, run) = tested[0]
    shown = "\n".join(trade_lines(run, closes))
    assert "1. 20 of share:US:QQQ: +215.25" in shown
    assert (
        "BUY  decided 2026-01-05 14:31, after a minute that ended at 100. Filled in the minute from"
        " 2026-01-05 14:31: last trade 101, 101.01 with the gap, fees 2.16" in shown
    )

    save_prices(database, [bar(OPENS + MINUTE, 105)])
    closes = stored_closes(databases, "sample", wanted)
    (problem,) = check_lines(tested, closes)
    assert "share:US:QQQ at 2026-01-05 14:31 was 101 and is stored as 105 now" in problem

    database.execute("DELETE FROM engine.price")
    (problem,) = check_lines(tested, stored_closes(databases, "sample", wanted))
    assert "aren't stored now" in problem

    wrong = Saved(1, saved.made_at, saved.about, replace(saved.totals, profit=Decimal(1000)), 1)
    (problem,) = check_lines([(wrong, run)], closes | dict.fromkeys(wanted, Decimal(101)))[:1]
    assert "profit was saved as 1000, but its trades make 145.76" in problem


# Too few trades


@pytest.mark.parametrize(("trades", "warned"), [(29, True), (30, False)])
def test_fewer_than_30_trades_gives_a_warning(
    tmp_path: Path, database: psycopg.Connection, trades: int, warned: bool
) -> None:
    run = share_run(tmp_path, bars([100, 101, 200, 102] * trades))
    assert totals(run).trades == trades
    shown = show(database, save_test(database, [run]))
    assert ("WARNING: too few to judge" in shown) == warned
    assert ("too few to judge" in "\n".join(listed(database))) == warned


# The final check


@pytest.mark.parametrize(
    ("first", "last", "practice_ends", "final_starts"),
    [
        # Four sessions, so one is kept.
        (date(2026, 1, 5), date(2026, 1, 8), date(2026, 1, 7), date(2026, 1, 8)),
        # Five sessions, with a weekend at the end: a quarter is rounded up to two.
        (date(2026, 1, 5), date(2026, 1, 11), date(2026, 1, 7), date(2026, 1, 8)),
        (date(2026, 1, 5), date(2026, 1, 6), date(2026, 1, 5), date(2026, 1, 6)),
    ],
)
def test_the_latest_quarter_of_the_sessions_is_kept_apart(
    first: date, last: date, practice_ends: date, final_starts: date
) -> None:
    split = split_dates(SPY, first, last)
    assert split.practice == (date(2026, 1, 5), practice_ends)
    assert split.final[0] == final_starts


def test_a_final_check_needs_days_to_keep() -> None:
    with pytest.raises(SimulatorError, match="aren't enough days"):
        split_dates(SPY, TODAY, TODAY)


def test_each_use_of_the_final_dates_is_counted(
    tmp_path: Path, database: psycopg.Connection
) -> None:
    final = (NEXT_OPENS.date(), NEXT_OPENS.date() + timedelta(days=1))
    practice = share_run(tmp_path, bars([100, 101]), final=final)
    checked = share_run(tmp_path, bars([100, 101], NEXT_OPENS), Part.FINAL, final)
    about = practice.about
    save_test(database, [practice])
    assert uses(database, about) == Uses(0, 0, 0)
    save_test(database, [checked])
    # A changed rule is another version of the same one, and another name is another rule.
    save_test(database, [replace(checked, about=replace(checked.about, rule_version="2"))])
    save_test(database, [replace(checked, about=replace(checked.about, rule="other"))])
    assert uses(database, about) == Uses(3, 2, 0)
    # Both gaps of an option test are one use.
    pair, _ = option_runs(tmp_path)
    moved = [replace(run, about=replace(checked.about, gap=run.about.gap)) for run in pair]
    save_test(database, moved)
    assert uses(database, about) == Uses(4, 3, 0)
    # Other dates, another share and another source aren't uses of these.
    for change in (
        {"first": OPENS + timedelta(days=9), "last": OPENS + timedelta(days=9, hours=1)},
        {"instrument": SPY},
        {"source": "another"},
    ):
        save_test(database, [replace(checked, about=replace(checked.about, **change))])
    assert uses(database, about) == Uses(4, 3, 0)
    # Practice on these dates, from when they weren't kept apart yet.
    save_test(database, [replace(checked, about=replace(checked.about, part=Part.PRACTICE))])
    assert uses(database, about) == Uses(4, 3, 1)


def test_crypto_that_ends_at_midnight_doesnt_reach_the_next_day(
    tmp_path: Path, database: psycopg.Connection
) -> None:
    run = share_run(tmp_path, bars([100, 101]))
    midnight = OPENS.replace(hour=0, minute=0) + timedelta(days=1)
    final = (midnight.date(), midnight.date())
    about = replace(run.about, instrument=CryptoPair("ETH", "USDT"), last=midnight, final=final)
    save_test(database, [replace(run, about=about)])
    assert uses(database, about) == Uses(0, 0, 0)


# Comparing


def test_only_results_tested_in_the_same_way_share_a_heading(
    tmp_path: Path, database: psycopg.Connection
) -> None:
    run = share_run(tmp_path, TWO_DAYS)
    other_rule = replace(run, about=replace(run.about, rule="other", rule_version="2"))
    dearer: Test = replace(
        a_test(TWO_DAYS, rule_from(tmp_path, BY_PRICE)),
        account=replace(PATIENT, trade_size=Decimal(100)),
    )
    other_settings = record(simulate(PlainSimulator(), dearer), dearer, Part.PRACTICE, LATER)
    for each in (run, other_rule, other_settings):
        save_test(database, [each])
    lines = listed(database)
    headings = [line for line in lines if line.startswith("QQQ")]
    assert [heading.split()[-1] for heading in headings] == ["1", "2"]
    after = lines.index(headings[1])
    assert "mine" in "".join(lines[after + 2 : after + 4])
    assert "other" in "".join(lines[after + 2 : after + 4])
    assert lines[-1].startswith("Different settings")
    assert [saved.about.rule for saved in list_tests(database, "other")] == ["other"]
    # Nothing here shows how much is in the account.
    assert "10,000" not in "\n".join(lines)


# The commands


@pytest.fixture
def stored(
    empty_database: str, alembic_config: Config, monkeypatch: pytest.MonkeyPatch
) -> Iterator[psycopg.Connection]:
    command.upgrade(alembic_config, "head")
    monkeypatch.setenv(PRICE_SOURCE, "sample")
    monkeypatch.setattr(commands, "SIMULATOR", PlainSimulator)
    assert commands.main(["download"]) == 0
    with connect(os.environ) as connection:
        connection.autocommit = True
        yield connection
        connection.execute("TRUNCATE engine.instrument CASCADE")


def test_the_commands_save_show_and_check_a_result(
    stored: psycopg.Connection, capsys: pytest.CaptureFixture[str]
) -> None:
    def run(*arguments: str) -> tuple[int, str]:
        capsys.readouterr()
        code = commands.main(arguments)
        return code, capsys.readouterr().out

    assert run("results")[0] == 1
    assert run("result", "1")[0] == 1
    code, shown = run("simulate", "example")
    assert code == 0
    # The sample has three days, so the last is kept apart.
    assert "practice dates 2026-01-05 to 2026-01-06, 2 days" in shown
    assert "Kept apart for a final check: 2026-01-07. Used so far: never." in shown
    for count in ("once", "2 times"):
        code, shown = run("simulate", "example", "--final")
        assert "final-check dates 2026-01-07 to 2026-01-07, 1 day\n" in shown
        assert f"Used so far: {count}, and {count} by this rule" in shown
    numbers = [saved.number for saved in list_tests(stored)]
    assert len(numbers) == 3
    code, shown = run("results")
    assert code == 0
    assert all(f"{number}  example" in shown for number in numbers)
    code, shown = run("result", str(numbers[0]), "--trades")
    assert code == 0
    assert "Checked: every total adds up" in shown
    assert "Filled in the minute from 2026-01-07" in shown
    # A price that's corrected later is noticed.
    stored.execute("UPDATE engine.price SET low = 1, close = 1")
    code, shown = run("result", str(numbers[0]))
    assert code == 1
    assert "This result no longer adds up" in shown


def test_a_final_check_that_cant_be_saved_shows_nothing(
    stored: psycopg.Connection, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def fail(*_: object) -> int:
        raise psycopg.OperationalError("SYNTHETIC")

    monkeypatch.setattr(commands, "save_test", fail)
    assert commands.main(["simulate", "example", "--final"]) == 1
    assert "Profit" not in capsys.readouterr().out


def test_older_tables_are_noticed_before_the_test_starts(
    stored: psycopg.Connection, alembic_config: Config, capsys: pytest.CaptureFixture[str]
) -> None:
    command.downgrade(alembic_config, "0002")
    capsys.readouterr()
    try:
        assert commands.main(["simulate", "example"]) == 1
        shown = capsys.readouterr()
        assert "Run `make migrate` first" in shown.err
        assert "Testing" not in shown.out
    finally:
        command.upgrade(alembic_config, "head")
