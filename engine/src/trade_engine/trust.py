"""Says how far to trust a result, and asks for more the more tries it took to get there.

Try enough rules on the same prices and one does well by luck. This uses the deflated Sharpe ratio
of Bailey and López de Prado (2014), https://ssrn.com/abstract=2460551, which raises the bar with
every try. See docs/trust.md for where it differs. It judges what has happened, and doesn't predict.
"""

from collections.abc import Hashable, Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from enum import StrEnum
from math import e, fsum, sqrt
from statistics import NormalDist, fmean, stdev

from trade_engine.final_check import Part
from trade_engine.results import Totals

ENOUGH_DAYS = 30
CONFIDENCE = 0.95
_EULER = 0.5772156649015329
_NORMAL = NormalDist()


class Verdict(StrEnum):
    """From the least trust to the most."""

    TOO_LITTLE = "too little"
    """Too few trades or days, or a profit that isn't known."""
    LOST = "lost"
    NOT_ENOUGH = "not enough"
    """Luck explains it, after this many tries."""
    PRACTICE = "practice"
    """More than luck explains, but on dates that rules are changed to fit."""
    HELD_UP = "held up"
    """More than luck explains, on the dates kept for a final check."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Tried:
    """One saved run, as the change in the account each day."""

    rule: str
    way: Hashable
    """The rule's version and the settings. The same way twice is one try."""
    pool: Hashable
    """What it was tested on, and with which gap. Tries only count against others in their pool."""
    days: dict[date, float]


@dataclass(frozen=True, slots=True, kw_only=True)
class Bar:
    """How much profit it takes to stand out from luck, in US dollars."""

    luck: float
    """What the best of this many tries would be expected to make with no skill at all."""
    alone: float
    """What it would have needed if it had been the only try."""
    needed: float


@dataclass(frozen=True, slots=True, kw_only=True)
class Trust:
    verdict: Verdict
    days: int
    tries: int
    """Every different version or setting tested on any of the same dates, this one included."""
    by_rule: int
    """The ones with this rule's name."""
    separate: float
    """What the tries come to once those that did nearly the same are counted together."""
    bar: Bar | None
    """None if there's too little to work it out from."""


def judge(run: Tried, everything: Iterable[Tried], totals: Totals, part: Part) -> Trust:
    """`everything` can hold runs from other pools and dates. They're left out."""
    return Judge(everything).judge(run, totals, part)


class Judge:
    """Judges many runs against the same tries, without comparing the tries again for each."""

    def __init__(self, everything: Iterable[Tried]) -> None:
        self._pools: dict[Hashable, list[Tried]] = {}
        for each in everything:
            self._pools.setdefault(each.pool, []).append(each)
        self._counted: dict[Hashable, tuple[list[Tried], float]] = {}

    def judge(self, run: Tried, totals: Totals, part: Part) -> Trust:
        key = run.pool, tuple(run.days)
        if key not in self._counted:
            tries = different_tries(self._pools.get(run.pool, []), run.days)
            self._counted[key] = tries, separate_tries(tries, list(run.days))
        tries, separate = self._counted[key]
        changes = list(run.days.values())
        enough = not totals.too_few and len(changes) >= ENOUGH_DAYS
        bar = _bar(changes, separate) if enough else None
        if bar is None or totals.profit is None:
            verdict = Verdict.TOO_LITTLE
        elif totals.profit <= 0:
            verdict = Verdict.LOST
        elif fsum(changes) < bar.needed:
            verdict = Verdict.NOT_ENOUGH
        else:
            verdict = Verdict.HELD_UP if part is Part.FINAL else Verdict.PRACTICE
        return Trust(
            verdict=verdict,
            days=len(changes),
            tries=len(tries),
            by_rule=sum(each.rule == run.rule for each in tries),
            separate=separate,
            bar=bar,
        )


def overall(trusts: Sequence[Trust]) -> Trust:
    """The least trusted one. An option result is only as good as its worse gap."""
    order = list(Verdict)
    return min(trusts, key=lambda trust: order.index(trust.verdict))


# Counting


def different_tries(pool: Iterable[Tried], days: Iterable[date]) -> list[Tried]:
    """One for each way of trading that was tested on any of these days."""
    wanted = set(days)
    best: dict[Hashable, tuple[int, Tried]] = {}
    for each in pool:
        shared = len(wanted & each.days.keys())
        if shared and shared >= best.get(each.way, (0, each))[0]:
            best[each.way] = shared, each
    return [each for _, each in best.values()]


def separate_tries(tries: Sequence[Tried], days: Sequence[date]) -> float:
    """How many tries with nothing in common these are worth: the paper's appendix A.3.

    Tries that all did the same come to one, and unrelated ones to as many as there are.
    """
    count = len(tries)
    if count < 2:
        return float(count)
    # The squared length of the sum of the lines is every pair's correlation, added up. That
    # takes one pass, where comparing each pair would take one for every pair.
    together = [0.0] * len(days)
    traded = 0
    for each in tries:
        line = _one_long([each.days.get(day, 0.0) for day in days])
        if line:
            traded += 1
            together = [total + part for total, part in zip(together, line, strict=True)]
    pairs = fsum(total * total for total in together) - traded
    alike = min(1.0, max(0.0, pairs / (count * (count - 1))))
    return alike + (1 - alike) * count


def _one_long(values: Sequence[float]) -> list[float] | None:
    """Moved to an average of 0 and scaled to a length of 1. None if it never changed."""
    middle = fmean(values)
    length = sqrt(fsum((value - middle) ** 2 for value in values))
    return [(value - middle) / length for value in values] if length else None


# The bar


def best_of(tries: float) -> float:
    """The highest of this many draws from a normal distribution, on average: the paper's (1)."""
    if tries <= 1:
        return 0.0
    first = _NORMAL.inv_cdf(1 - 1 / tries)
    second = _NORMAL.inv_cdf(1 - 1 / (tries * e))
    # It's an estimate for many tries, and drops below zero between one and about 1.3.
    return max(0.0, (1 - _EULER) * first + _EULER * second)


def confidence(sharpe: float, luck: float, days: int, skew: float, tails: float) -> float:
    """How sure it is that the real Sharpe ratio is above `luck`: the paper's (2). Both are daily.

    `tails` is the kurtosis, which is 3 for a normal distribution.
    """
    return _NORMAL.cdf((sharpe - luck) * sqrt(days - 1) / _spread(sharpe, skew, tails))


def _spread(sharpe: float, skew: float, tails: float) -> float:
    return sqrt(max(0.0, 1 - skew * sharpe + (tails - 1) / 4 * sharpe**2))


def _bar(changes: Sequence[float], separate: float) -> Bar | None:
    days, swing = len(changes), stdev(changes)
    if not swing:
        return None
    middle = fmean(changes)
    second, third, fourth = (fmean((change - middle) ** n for change in changes) for n in (2, 3, 4))
    spread = _spread(middle / swing, third / second**1.5, fourth / second**2)
    # A rule with no skill still has a Sharpe ratio, by luck, of about 1 / sqrt(days - 1).
    dollars = swing * days / sqrt(days - 1)
    luck = best_of(separate) * dollars
    # `confidence` turned around: the profit at which it's exactly CONFIDENCE.
    margin = _NORMAL.inv_cdf(CONFIDENCE) * spread * dollars
    return Bar(luck=luck, alone=margin, needed=luck + margin)
