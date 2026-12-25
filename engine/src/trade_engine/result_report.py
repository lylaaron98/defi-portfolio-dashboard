"""Puts saved results into words, for `simulate`, `results` and `result`."""

import json
from collections import Counter
from collections.abc import Iterator, Mapping, Sequence
from datetime import datetime
from decimal import Decimal

from trade_engine.costs import GapSize
from trade_engine.final_check import Dates, Part
from trade_engine.instruments import Share
from trade_engine.result_store import Moment, Saved, Uses, moments_used, settled_with
from trade_engine.results import (
    ENOUGH_TRADES,
    MINUTE,
    About,
    NoteKind,
    Position,
    Run,
    Totals,
    positions,
    totals,
)
from trade_engine.trust import ENOUGH_DAYS, Trust, Verdict, overall

_ESTIMATE = "Both are estimates, because the real gap isn't known."
_GAPS = {GapSize.ASSUMED: "Assumed gap", GapSize.NARROW: "Narrow gap", GapSize.WIDE: "Wide gap"}
_SEVERAL = 5


def describe_test(
    tested: Sequence[tuple[Saved, Run]], used: Uses, trusts: Sequence[Trust]
) -> Iterator[str]:
    """One test in full. A test of options has its narrow and wide gap side by side."""
    saved, first = tested[0]
    about = saved.about
    dates = f"{first.days[0].day} to {first.days[-1].day}"
    yield (
        f"Result {saved.number}: {about.rule} on {_what(about)}, {_PARTS[about.part]} dates"
        f" {dates}, {_count(len(first.days), 'day')}"
    )
    yield f"  Version {about.rule_version}, {about.simulator} {about.simulator_version}"
    yield f"  Prices from {about.source}, the last trade of each minute"
    if about.options:
        yield f"  {_ESTIMATE}"
    yield from _side_by_side(tested)
    for saved, _ in tested:
        if saved.totals.too_few:
            gap = f" with the {_GAPS[saved.about.gap].lower()}" if about.options else ""
            finished = _count(saved.totals.trades, "trade")
            yield (
                f"  WARNING: too few to judge. It finished {finished}{gap}, and with fewer than"
                f" {ENOUGH_TRADES}, luck explains the result as well as the rule does."
            )
    for note in first.notes:
        if note.kind is NoteKind.LEFT_OUT:
            yield f"  Left out {note.at:%Y-%m-%d}: {note.reason}"
    for saved, run in tested:
        gap = f"{_GAPS[saved.about.gap]}: " if about.options else ""
        yield from (f"  {gap}{line}" for line in uncertain(run))
    yield from _final_check(about, used)
    yield from _trust(tested, trusts)


_PARTS = {Part.PRACTICE: "practice", Part.FINAL: "final-check"}


def _what(about: About) -> str:
    name = about.instrument.symbol if isinstance(about.instrument, Share) else about.instrument.id
    return f"{name} options" if about.options else name


def _side_by_side(tested: Sequence[tuple[Saved, Run]]) -> Iterator[str]:
    columns = [dict(_figures(saved.totals, run)) for saved, run in tested]
    yield _row("", [_GAPS[saved.about.gap] for saved, _ in tested])
    for name in columns[0]:
        yield _row(name, [column[name] for column in columns])
    yield _row("Fingerprint", [saved.about.fingerprint for saved, _ in tested])


def _row(name: str, values: Sequence[str]) -> str:
    return f"  {name:<26}{''.join(f'{value:>20}' for value in values)}"


def _figures(found: Totals, run: Run) -> Iterator[tuple[str, str]]:
    yield "Profit after fees and gap", _money(found.profit, "not known")
    yield "Finished trades", f"{found.trades:,}"
    yield "Win rate", _rate(found)
    yield "Average gain", _money(found.average_gain)
    yield "Average loss", _money(None if found.average_loss is None else -found.average_loss)
    yield "Largest fall", _money(-found.largest_fall)
    yield "Worst day", _money(found.worst_day_change)
    yield "  which was", f"{found.worst_day}"
    yield "Fees", _money(found.fees)
    yield "Cost of the gap", _money(found.gap_cost)
    yield "Days stopped by the limit", f"{sum(day.stopped for day in run.days):,}"
    if run.about.options:
        worthless = sum(not settled.price for settled in run.settled)
        yield "Held to expiry", f"{len(run.settled):,}"
        yield "  worthless", f"{worthless:,}"


def _rate(found: Totals) -> str:
    return "none" if found.win_rate is None else f"{found.win_rate:.0f}%"


def _money(amount: Decimal | None, missing: str = "none") -> str:
    return missing if amount is None else f"{amount:,.2f}"


def uncertain(run: Run) -> Iterator[str]:
    """What didn't trade, what's still held, and anything else that makes it less certain."""
    last = list(positions(run))[-1:]
    if last and last[0].gain is None:
        bought = last[0].bought
        price = (
            f"counted at the last price of {run.last_price}"
            if run.last_price is not None
            else "with no price for it, so the profit isn't known"
        )
        yield f"Still holding {_number(bought.quantity)} of {bought.instrument.id}, {price}"
    reasons = Counter(
        note.reason for note in run.notes if note.kind in (NoteKind.MISSED, NoteKind.REFUSED)
    )
    for reason, times in sorted(reasons.items()):
        yield f"Not traded, {_times(times)}: {reason}"
    for note in run.notes:
        if note.kind is NoteKind.CHECK:
            yield f"Check {note.instrument.id} on {note.at:%Y-%m-%d}: {note.reason}"


def _final_check(about: About, used: Uses) -> Iterator[str]:
    kept = _dates(about.final)
    if about.part is Part.PRACTICE:
        yield f"  Kept apart for a final check: {kept}. Used so far: {_times(used.final)}."
    else:
        yield (
            f"  These dates were kept apart for a final check. Used so far: {_times(used.final)},"
            f" and {_times(used.final_by_rule)} by this rule. Each use makes them say less."
        )
    if used.practice:
        yield (f"  {_count(used.practice, 'practice test')} also covered some of these dates.")


TRUST = {
    Verdict.TOO_LITTLE: "too little to judge",
    Verdict.LOST: "didn't make money",
    Verdict.NOT_ENOUGH: "not enough evidence",
    Verdict.PRACTICE: "passed practice only",
    Verdict.HELD_UP: "held up so far",
}
_WHY = {
    Verdict.TOO_LITTLE: (
        f"It takes {ENOUGH_TRADES} finished trades, {ENOUGH_DAYS} days and a known profit to judge."
    ),
    Verdict.LOST: "There's no profit to explain.",
    Verdict.NOT_ENOUGH: "Luck could explain this result.",
    Verdict.PRACTICE: (
        "It made more than luck explains, but rules get changed to fit practice dates. The final"
        " check is the real test."
    ),
    Verdict.HELD_UP: (
        "It made more than luck explains, on dates kept apart. That isn't a promise about later."
    ),
}


def _trust(tested: Sequence[tuple[Saved, Run]], trusts: Sequence[Trust]) -> Iterator[str]:
    worst = overall(trusts)
    yield f"How far to trust it: {TRUST[worst.verdict]}. {_WHY[worst.verdict]}"
    yield (
        f"  Tries on these dates: {worst.tries:,}, with {worst.by_rule:,} by this rule. They count"
        f" as {worst.separate:,.1f} separate ones, because some did much the same."
        if worst.separate < worst.tries - 0.05
        else f"  Tries on these dates: {worst.tries:,}, with {worst.by_rule:,} by this rule."
    )
    for (saved, _), trust in zip(tested, trusts, strict=True):
        if bar := trust.bar:
            gap = f"{_GAPS[saved.about.gap]}: " if saved.about.options else ""
            yield (
                f"  {gap}Made {_money(saved.totals.profit, 'an unknown amount')}. It needs"
                f" {bar.needed:,.2f} to stand out from luck, or {bar.alone:,.2f} if it had been the"
                f" only try. The luckiest of that many would make about {bar.luck:,.2f}."
            )


def _dates(dates: Dates) -> str:
    first, last = dates
    return f"{first}" if first == last else f"{first} to {last}"


def _count(count: int, what: str) -> str:
    return f"{count:,} {what}{'' if count == 1 else 's'}"


def _times(count: int) -> str:
    return "never" if not count else "once" if count == 1 else f"{count:,} times"


# Every trade, and whether it still adds up


def trade_lines(run: Run, closes: Mapping[Moment, Decimal]) -> Iterator[str]:
    """Each trade with its prices. Times are in UTC."""
    yield "Every trade, with times in UTC. Each price is for one share or coin."
    for number, position in enumerate(positions(run), 1):
        bought, sold = position.bought, position.sold
        yield f"{number}. {_number(bought.quantity)} of {bought.instrument.id}: {_ending(position)}"
        for trade in (bought, sold):
            if trade is None:
                continue
            decided = closes.get((run.about.instrument, trade.decided_on))
            seen = "not stored now" if decided is None else f"{decided}"
            yield (
                f"   {trade.side.upper():<4} decided {_at(trade.decided_at)}, after a minute that"
                f" ended at {seen}. Filled in the minute from {_at(trade.minute)}: last trade"
                f" {trade.last_trade}, {trade.price} with the gap, fees {trade.fee}"
            )
        if settled := position.settled:
            yield (
                f"   EXPIRED {_at(settled.at)}, with the share at {settled.share_price}:"
                f" worth {settled.price}"
            )


def _ending(position: Position) -> str:
    return "still held" if position.gain is None else f"{position.gain:+,.2f}"


def check_lines(tested: Sequence[tuple[Saved, Run]], closes: Mapping[Moment, Decimal]) -> list[str]:
    """Everything about a saved result that no longer adds up. Nothing if all of it does."""
    problems = []
    for saved, run in tested:
        gap = _GAPS[saved.about.gap]
        again = totals(run)
        for name in Totals.__dataclass_fields__:
            was, now = getattr(saved.totals, name), getattr(again, name)
            if was != now:
                problems.append(f"{gap}: {name} was saved as {was}, but its trades make {now}.")
        gone = []
        changed = []
        for moment, used in moments_used(run).items():
            stored = closes.get(moment)
            if stored is None:
                gone.append(moment)
            elif used is not None and stored != used:
                changed.append((moment, used, stored))
        for moment, used in settled_with(run).items():
            stored = closes.get(moment)
            if stored is None:
                gone.append(moment)
            elif round(stored, 2) != used:
                changed.append((moment, used, stored))
        problems += [
            f"{gap}: {_moment(moment)} was {used} and is stored as {stored} now."
            for moment, used, stored in changed[:_SEVERAL]
        ]
        if len(changed) > _SEVERAL:
            problems.append(f"{gap}: {len(changed) - _SEVERAL:,} more prices have changed.")
        if gone:
            problems.append(
                f"{gap}: {len(gone):,} of the prices it used aren't stored now, starting with"
                f" {_moment(gone[0])}."
            )
    return problems


def _moment(moment: Moment) -> str:
    instrument, starts_at = moment
    return f"{instrument.id} at {_at(starts_at)}"


def _at(moment: datetime) -> str:
    return f"{moment:%Y-%m-%d %H:%M}"


def _number(quantity: Decimal) -> str:
    return f"{quantity.normalize():f}"


# Comparing


def compare(found: Sequence[Saved], trusts: Sequence[Trust]) -> Iterator[str]:
    """Every result, grouped so that those under one heading were tested in the same way."""
    groups: dict[tuple[object, ...], list[tuple[Saved, Trust]]] = {}
    for saved, trust in zip(found, trusts, strict=True):
        groups.setdefault(alike(saved.about), []).append((saved, trust))
    marks: dict[str, int] = {}
    for group in groups.values():
        about = group[0][0].about
        mark = marks.setdefault(_settings(about), len(marks) + 1)
        yield ""
        yield (
            f"{_what(about)}, {_PARTS[about.part]} dates {about.first:%Y-%m-%d} to"
            f" {about.last - MINUTE:%Y-%m-%d}, prices from {about.source}, {about.simulator}"
            f" {about.simulator_version}, settings {mark}"
        )
        if about.options:
            yield f"  {_ESTIMATE}"
        yield (
            f"  {'No.':>5}  {'Rule':<20}{'Version':<14}{'Gap':<9}{'Trades':>7}{'Won':>6}"
            f"{'Av. gain':>11}{'Av. loss':>11}{'Fall':>12}{'Worst day':>12}{'Profit':>12}  Trust"
        )
        for saved, trust in group:
            yield _outline(saved, trust)
    if any(saved.totals.too_few for saved in found):
        yield ""
        yield f"* Fewer than {ENOUGH_TRADES} finished trades, which is too few to judge."
    if len(marks) > 1:
        yield "Different settings mean the account, fees or gap weren't the same."


def _outline(saved: Saved, trust: Trust) -> str:
    about, found = saved.about, saved.totals
    trades = f"{found.trades:,}{'*' if found.too_few else ''}"
    loss = None if found.average_loss is None else -found.average_loss
    return (
        f"  {saved.number:>5}  {about.rule:<20}{about.rule_version:<14}{about.gap:<9}{trades:>7}"
        f"{_rate(found):>6}{_money(found.average_gain):>11}{_money(loss):>11}"
        f"{_money(-found.largest_fall):>12}{_money(found.worst_day_change):>12}"
        f"{_money(found.profit, 'not known'):>12}  {TRUST[trust.verdict]}"
    )


def alike(about: About) -> tuple[object, ...]:
    """The same for results that were tested in the same way, so that they can be compared."""
    return (
        about.instrument,
        about.options,
        about.part,
        about.source,
        about.first,
        about.last,
        about.simulator,
        about.simulator_version,
        _settings(about),
    )


def _settings(about: About) -> str:
    return json.dumps(about.settings, sort_keys=True)
