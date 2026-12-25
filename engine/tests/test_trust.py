"""How far to trust a result. SYNTHETIC only."""

import random
from collections.abc import Callable, Sequence
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal
from math import sqrt
from pathlib import Path
from statistics import fmean, stdev

import psycopg
import pytest
from simulations import SPY
from test_results import TWO_DAYS, option_runs, share_run

from trade_engine.final_check import Part
from trade_engine.result_report import compare, describe_test
from trade_engine.result_store import Uses, list_tests, load_test, save_test, trust_in
from trade_engine.results import Run, RunDay, Totals, totals
from trade_engine.trust import (
    CONFIDENCE,
    Tried,
    Trust,
    Verdict,
    best_of,
    confidence,
    judge,
    overall,
    separate_tries,
)

FIRST = date(2026, 1, 1)
DAYS = [FIRST + timedelta(days=n) for n in range(400)]


def tried(changes: Sequence[float], way: str = "a", first: int = 0, rule: str = "mine") -> Tried:
    days = dict(zip(DAYS[first:], changes, strict=False))
    return Tried(rule=rule, way=way, pool="QQQ", days=days)


def noise(seed: int, days: int = 250, middle: float = 0.0) -> list[float]:
    chance = random.Random(seed)  # noqa: S311
    return [chance.gauss(middle, 10) for _ in range(days)]


def with_profit(profit: float, days: int = 250) -> list[float]:
    """The same ups and downs each time, moved to add up to this."""
    changes = noise(0, days)
    return [change - fmean(changes) + profit / days for change in changes]


def made(profit: float | None, trades: int = 40) -> Totals:
    nothing = Decimal(0)
    return Totals(
        profit=None if profit is None else Decimal(profit),
        trades=trades,
        won=trades,
        lost=0,
        gains=nothing,
        losses=nothing,
        fees=nothing,
        gap_cost=nothing,
        largest_fall=nothing,
        worst_day=FIRST,
        worst_day_change=nothing,
    )


def judged(run: Tried, others: Sequence[Tried] = (), part: Part = Part.PRACTICE) -> Trust:
    return judge(run, [run, *others], made(sum(run.days.values())), part)


# The method


def test_it_matches_the_example_in_the_paper() -> None:
    # Five years of 250 days, a yearly Sharpe ratio of 2.5, a skewness of -3 and a kurtosis of 10.
    # The tries' yearly Sharpe ratios have a variance of 1/2.
    def paper(tries: int, skew: float = -3, tails: float = 10) -> float:
        luck = sqrt(1 / 2 / 250) * best_of(tries)
        return confidence(2.5 / sqrt(250), luck, 1250, skew, tails)

    assert paper(100) == pytest.approx(0.9004, abs=0.0001)
    assert paper(46) == pytest.approx(0.9505, abs=0.0001)
    # With normal returns it would have held for 88 tries.
    assert paper(88, 0, 3) == pytest.approx(0.9505, abs=0.0001)


def test_the_luckiest_of_many_unskilled_tries_is_what_the_bar_says() -> None:
    chance = random.Random(3)  # noqa: S311
    for tries in (5, 20, 100):
        best = fmean(max(chance.gauss(0, 1) for _ in range(tries)) for _ in range(3000))
        assert best_of(tries) == pytest.approx(best, abs=0.08)


def test_the_bar_never_falls_as_the_tries_grow() -> None:
    bars = [best_of(1 + n / 10) for n in range(500)]
    assert bars == sorted(bars)
    assert bars[0] == 0


def test_the_profit_needed_is_where_the_papers_confidence_is_reached() -> None:
    others = [tried(noise(n), f"other {n}") for n in range(1, 20)]
    for profit in range(100, 1200, 50):
        run = tried(with_profit(profit))
        found = judged(run, others)
        changes = list(run.days.values())
        middle, swing = fmean(changes), stdev(changes)
        second, third, fourth = (fmean((each - middle) ** n for each in changes) for n in (2, 3, 4))
        sure = confidence(
            middle / swing,
            best_of(found.separate) / sqrt(249),
            250,
            third / second**1.5,
            fourth / second**2,
        )
        assert found.bar is not None
        assert (profit >= found.bar.needed) == (sure >= CONFIDENCE)
        assert found.verdict is (Verdict.PRACTICE if sure >= CONFIDENCE else Verdict.NOT_ENOUGH)


def test_rules_with_no_skill_rarely_pass_however_many_are_tried() -> None:
    passed = fooled = 0
    for search in range(100):
        tries = [tried(noise(1000 * search + n, 60), f"{n}") for n in range(20)]
        best = max(tries, key=lambda each: sum(each.days.values()))
        found = judged(best, tries)
        assert found.bar
        fooled += sum(best.days.values()) >= found.bar.alone
        passed += found.verdict is Verdict.PRACTICE
    # Without counting the tries, most of these searches would seem to find something.
    assert fooled > 50
    assert passed <= 5


# Counting


def test_the_same_result_is_marked_down_as_the_tries_grow() -> None:
    run = tried(with_profit(400))
    others = [tried(noise(n), f"other {n}", rule="other") for n in range(1, 60)]
    alone, some, many = (judged(run, others[:n]) for n in (0, 9, 59))
    assert (alone.tries, some.tries, many.tries) == (1, 10, 60)
    assert many.by_rule == 1
    assert (alone.verdict, many.verdict) == (Verdict.PRACTICE, Verdict.NOT_ENOUGH)
    assert alone.bar
    assert some.bar
    assert many.bar
    assert alone.bar.luck == 0
    assert alone.bar.needed == alone.bar.alone == many.bar.alone
    assert alone.bar.needed < some.bar.needed < many.bar.needed


def test_a_version_tested_twice_is_one_try() -> None:
    run = tried(noise(1))
    longer = tried([*noise(1), 5, 6], "a")
    assert judged(run, [run, longer]).tries == 1


def test_nearly_the_same_tries_count_as_about_one() -> None:
    run = tried(noise(1))
    near = [
        tried([a + b / 20 for a, b in zip(noise(1), noise(n), strict=True)], f"near {n}")
        for n in range(2, 12)
    ]
    found = judged(run, near)
    assert found.tries == 11
    assert found.separate < 1.1
    apart = judged(run, [tried(noise(n), f"apart {n}") for n in range(2, 12)])
    assert apart.separate > 10


def test_counting_separate_tries_agrees_with_comparing_every_pair() -> None:
    lines = [noise(n, 40) for n in range(4)]
    lines.append([a + b for a, b in zip(lines[0], lines[1], strict=True)])

    def alike(one: list[float], two: list[float]) -> float:
        a, b = fmean(one), fmean(two)
        both = sum((x - a) * (y - b) for x, y in zip(one, two, strict=True))
        return both / sqrt(sum((x - a) ** 2 for x in one) * sum((y - b) ** 2 for y in two))

    pairs = [alike(one, two) for n, one in enumerate(lines) for two in lines[n + 1 :]]
    average = fmean(pairs)
    tries = [tried(line, f"{n}") for n, line in enumerate(lines)]
    assert average > 0
    assert separate_tries(tries, DAYS[:40]) == pytest.approx(average + (1 - average) * 5)


def test_only_tries_on_the_same_prices_and_dates_count() -> None:
    run = tried(noise(1, 60))
    elsewhere = replace(tried(noise(2, 60), "b"), pool="SPY")
    later = tried(noise(3, 60), "c", first=60)
    touching = tried(noise(4, 60), "d", first=59)
    assert judged(run, [elsewhere, later]).tries == 1
    assert judged(run, [elsewhere, later, touching]).tries == 2


def test_a_try_that_never_traded_still_counts() -> None:
    assert judged(tried(noise(1)), [tried([0.0] * 250, "b")]).separate == 2


# The verdict


@pytest.mark.parametrize(
    ("days", "trades", "profit", "expected"),
    [
        (250, 29, 900, Verdict.TOO_LITTLE),
        (250, 30, 900, Verdict.PRACTICE),
        (29, 40, 900, Verdict.TOO_LITTLE),
        (30, 40, 900, Verdict.PRACTICE),
        (250, 40, None, Verdict.TOO_LITTLE),
        (250, 40, 0, Verdict.LOST),
        (250, 40, -900, Verdict.LOST),
        (250, 40, 1, Verdict.NOT_ENOUGH),
    ],
)
def test_each_verdict(days: int, trades: int, profit: float | None, expected: Verdict) -> None:
    run = tried(with_profit(profit or 0, days))
    assert judge(run, [run], made(profit, trades), Part.PRACTICE).verdict is expected


def test_only_a_final_check_can_hold_up() -> None:
    run = tried(with_profit(900))
    assert judged(run, part=Part.FINAL).verdict is Verdict.HELD_UP
    assert judged(run, part=Part.PRACTICE).verdict is Verdict.PRACTICE


@pytest.mark.parametrize("changes", [[], [5.0], [0.0] * 50])
def test_nothing_to_measure_is_too_little(changes: list[float]) -> None:
    run = tried(changes)
    found = judge(run, [run], made(5), Part.PRACTICE)
    assert (found.verdict, found.bar) == (Verdict.TOO_LITTLE, None)


def test_options_are_only_trusted_as_far_as_their_worse_gap() -> None:
    good, bad = judged(tried(with_profit(900))), judged(tried(with_profit(10)))
    assert overall([good, bad]) is bad
    assert overall([bad, good]) is bad


# From the database


def saved_run(run: Run, changes: Sequence[float], version: str) -> Run:
    worth, days = Decimal(run.about.settings["account"]["starting_cash"]), []
    for day, change in zip(DAYS, changes, strict=False):
        worth += Decimal(change).quantize(Decimal("0.01"))
        days.append(RunDay(day, worth, Decimal(0), stopped=False))
    return replace(run, about=replace(run.about, rule_version=version), days=tuple(days))


@pytest.fixture
def made_up_run(tmp_path: Path) -> Callable[[Sequence[float], str], Run]:
    run = share_run(tmp_path, TWO_DAYS)
    return lambda changes, version: saved_run(run, changes, version)


def test_saved_tries_are_counted_from_the_database(
    database: psycopg.Connection, made_up_run: Callable[[Sequence[float], str], Run]
) -> None:
    first = save_test(database, [made_up_run(noise(1), "1")])
    before = trust_in(database, [load_test(database, first)[0][0]])[0]
    assert (before.tries, before.days) == (1, 250)
    save_test(database, [made_up_run(noise(2), "2")])
    save_test(database, [made_up_run(noise(2), "2")])
    changed = made_up_run(noise(3), "2")
    account = {**changed.about.settings["account"], "trade_size": "1"}
    settings = {**changed.about.settings, "account": account}
    save_test(database, [replace(changed, about=replace(changed.about, settings=settings))])
    other = made_up_run(noise(4), "4")
    save_test(database, [replace(other, about=replace(other.about, rule="other"))])
    for change in ({"instrument": SPY}, {"source": "another"}):
        run = made_up_run(noise(5), "5")
        save_test(database, [replace(run, about=replace(run.about, **change))])
    # The older result is marked down by tries that came after it.
    after = trust_in(database, [load_test(database, first)[0][0]])[0]
    assert (after.tries, after.by_rule) == (4, 3)
    found = list_tests(database)
    assert {each.tries for each in trust_in(database, found)} == {4, 1}
    assert trust_in(database, []) == []


def test_an_option_test_is_one_try_with_a_verdict_for_each_gap(
    tmp_path: Path, database: psycopg.Connection
) -> None:
    pair, _ = option_runs(tmp_path)
    save_test(database, [share_run(tmp_path, TWO_DAYS)])
    number = save_test(database, pair)
    trusts = trust_in(database, [saved for saved, _ in load_test(database, number)])
    assert [trust.tries for trust in trusts] == [1, 1]


def test_the_reasons_are_given_in_words(
    database: psycopg.Connection, made_up_run: Callable[[Sequence[float], str], Run]
) -> None:
    number = save_test(database, [made_up_run(with_profit(400), "0")])
    tested = load_test(database, number)
    enough = replace(tested[0][0].totals, trades=40, profit=Decimal(400))
    tested = [(replace(tested[0][0], totals=enough), tested[0][1])]
    for part, words in ((Part.PRACTICE, "passed practice only"), (Part.FINAL, "held up so far")):
        saved = replace(tested[0][0], about=replace(tested[0][0].about, part=part))
        trusts = trust_in(database, [saved])
        shown = "\n".join(describe_test([(saved, tested[0][1])], Uses(0, 0, 0), trusts))
        assert f"How far to trust it: {words}." in shown
        assert "Tries on these dates: 1, with 1 by this rule." in shown
        assert words in "\n".join(compare([saved], trusts))
    for n in range(1, 40):
        save_test(database, [made_up_run(noise(n % 30), f"{n}")])
    trusts = trust_in(database, [tested[0][0]])
    shown = "\n".join(describe_test(tested, Uses(0, 0, 0), trusts))
    assert "not enough evidence. Luck could explain this result." in shown
    assert "Tries on these dates: 40, with 40 by this rule. They count as" in shown
    assert "Made 400.00. It needs " in shown
    assert totals(tested[0][1]).too_few
