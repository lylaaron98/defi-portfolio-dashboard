"""What a saved result holds, and the totals worked out from its trades.

One `Run` is one rule on one instrument with one size of gap. A test of options makes two, with the
narrow gap and the wide one. The totals always come from the trades and days in the run, so anyone
can work them out again. See docs/results.md.
"""

from collections.abc import Iterator, Mapping, Sequence
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from enum import StrEnum
from typing import Any

from trade_engine.costs import GapSize, Side, units
from trade_engine.fills import Fill, Missed
from trade_engine.final_check import Dates, Part
from trade_engine.instruments import Instrument
from trade_engine.simulator import Day, Result, Settled, SimulatorError, Test
from trade_engine.usable_days import LeftOut

ENOUGH_TRADES = 30
"""With fewer finished trades than this, luck explains a result as well as the rule does."""

MINUTE = timedelta(minutes=1)
_NONE = Decimal(0)


@dataclass(frozen=True, slots=True, kw_only=True)
class Trade:
    """One order that was carried out."""

    instrument: Instrument
    side: Side
    quantity: Decimal
    decided_at: datetime
    minute: datetime
    """When the minute it filled in began."""
    last_trade: Decimal
    """The stored price of that minute."""
    price: Decimal
    """What was paid or received for one share or coin, with the gap already in it."""
    fee: Decimal

    @property
    def decided_on(self) -> datetime:
        """When the minute that made the rule decide began."""
        return self.decided_at - MINUTE

    @property
    def gap_cost(self) -> Decimal:
        return abs(self.price - self.last_trade) * self.quantity * units(self.instrument)

    @property
    def cash(self) -> Decimal:
        """What it does to the account, after its fee. Below zero for a purchase."""
        value = self.price * self.quantity * units(self.instrument)
        return (value if self.side is Side.SELL else -value) - self.fee


class NoteKind(StrEnum):
    MISSED = "missed"
    """An order with nobody to trade with."""
    REFUSED = "refused"
    """A purchase that never became an order."""
    LEFT_OUT = "left out"
    """A day that couldn't be used."""
    CHECK = "check"
    """Something that makes the result less certain."""


@dataclass(frozen=True, slots=True)
class Note:
    kind: NoteKind
    instrument: Instrument
    at: datetime
    reason: str
    side: Side | None = None
    quantity: Decimal | None = None


@dataclass(frozen=True, slots=True)
class RunDay:
    day: date
    worth: Decimal
    fall: Decimal
    stopped: bool
    """Whether the daily loss limit was reached."""


@dataclass(frozen=True, slots=True, kw_only=True)
class About:
    """What was tested, and how. Results are only worth comparing if most of this is the same."""

    rule: str
    rule_version: str
    simulator: str
    simulator_version: str
    source: str
    instrument: Instrument
    """What the rule watched."""
    gap: GapSize
    part: Part
    final: Dates
    """The dates that were kept for the final check when it ran."""
    first: datetime
    last: datetime
    settings: Mapping[str, Any]
    """The account and costs it used."""
    fingerprint: str

    @property
    def options(self) -> bool:
        return self.gap is not GapSize.ASSUMED


@dataclass(frozen=True, slots=True, kw_only=True)
class Totals:
    """In US dollars. A trade counts once it's finished: bought, then sold or expired."""

    profit: Decimal | None
    """After fees and the gap. None if the value of what's still held isn't known."""
    trades: int
    won: int
    lost: int
    gains: Decimal
    """Every trade that won, added up."""
    losses: Decimal
    """Every trade that lost, added up, as a figure above zero."""
    fees: Decimal
    gap_cost: Decimal
    largest_fall: Decimal
    """The most the account was ever below its highest point until then, minute by minute."""
    worst_day: date
    worst_day_change: Decimal
    """From the end of the session before. Above zero if every day was a good one."""

    @property
    def too_few(self) -> bool:
        return self.trades < ENOUGH_TRADES

    @property
    def win_rate(self) -> Decimal | None:
        """A percentage."""
        return Decimal(100 * self.won) / self.trades if self.trades else None

    @property
    def average_gain(self) -> Decimal | None:
        return self.gains / self.won if self.won else None

    @property
    def average_loss(self) -> Decimal | None:
        return self.losses / self.lost if self.lost else None


@dataclass(frozen=True, slots=True, kw_only=True)
class Run:
    about: About
    trades: tuple[Trade, ...]
    settled: tuple[Settled, ...]
    days: tuple[RunDay, ...]
    notes: tuple[Note, ...]
    last_price: Decimal | None
    """The price that what's still held counts at. None if nothing is, or it isn't known."""


@dataclass(frozen=True, slots=True)
class Position:
    """One purchase and how it ended. Still held if neither `sold` nor `settled` is there."""

    bought: Trade
    sold: Trade | None = None
    settled: Settled | None = None

    @property
    def gain(self) -> Decimal | None:
        """After fees and the gap. None while it's still held."""
        if self.sold:
            return self.bought.cash + self.sold.cash
        return self.bought.cash + self.settled.cash if self.settled else None


def positions(run: Run) -> Iterator[Position]:
    """Every purchase with the sale or expiry that ended it, in order."""
    ends: list[Trade | Settled] = sorted([*run.trades, *run.settled], key=_when)
    held: Trade | None = None
    for each in ends:
        if isinstance(each, Trade) and each.side is Side.BUY:
            if held:
                raise SimulatorError("A result has two purchases without a sale between them.")
            held = each
            continue
        what = each.instrument if isinstance(each, Trade) else each.contract
        if held is None or (what, each.quantity) != (held.instrument, held.quantity):
            raise SimulatorError("A result has a sale that doesn't match what was held.")
        yield Position(held, each) if isinstance(each, Trade) else Position(held, settled=each)
        held = None
    if held:
        yield Position(held)


def _when(each: Trade | Settled) -> datetime:
    return each.minute if isinstance(each, Trade) else each.at


def totals(run: Run) -> Totals:
    every = list(positions(run))
    finished = [position.gain for position in every if position.gain is not None]
    won = [gain for gain in finished if gain > 0]
    lost = [-gain for gain in finished if gain < 0]
    profit: Decimal | None = sum(finished, _NONE)
    if len(finished) < len(every):
        profit = _with_held(run, every[-1].bought, sum(finished, _NONE))
    before = starting_cash(run.about)
    changes = []
    for day in run.days:
        changes.append((day.worth - before, day.day))
        before = day.worth
    change, worst = min(changes)
    return Totals(
        profit=profit,
        trades=len(finished),
        won=len(won),
        lost=len(lost),
        gains=sum(won, _NONE),
        losses=sum(lost, _NONE),
        fees=sum((trade.fee for trade in run.trades), _NONE),
        gap_cost=sum((trade.gap_cost for trade in run.trades), _NONE),
        largest_fall=max(day.fall for day in run.days),
        worst_day=worst,
        worst_day_change=change,
    )


def starting_cash(about: About) -> Decimal:
    return Decimal(about.settings["account"]["starting_cash"])


def _with_held(run: Run, held: Trade, finished: Decimal) -> Decimal | None:
    if run.last_price is None:
        return None
    return finished + held.cash + run.last_price * held.quantity * units(held.instrument)


def record(
    result: Result, test: Test, part: Part, final: Dates, left_out: Sequence[LeftOut] = ()
) -> Run:
    """Put a simulator's result in the form that's saved, and check that it adds up."""
    run = Run(
        about=About(
            rule=result.rule,
            rule_version=result.rule_version,
            simulator=result.simulator,
            simulator_version=result.simulator_version,
            source=result.source,
            instrument=result.instrument,
            gap=result.gap,
            part=part,
            final=final,
            first=result.first,
            last=result.last,
            settings=_plain({"account": asdict(test.account), "costs": asdict(test.costs)}),
            fingerprint=result.fingerprint,
        ),
        trades=tuple(_trade(fill) for fill in result.fills),
        settled=result.settled,
        days=tuple(_day(day, result.stopped_days) for day in result.days),
        notes=tuple(_notes(result, left_out)),
        last_price=result.last_price if result.held else None,
    )
    if (profit := totals(run).profit) != result.profit:
        raise SimulatorError(
            f"The simulator made {result.profit}, but its trades add up to {profit}."
        )
    return run


def _trade(fill: Fill) -> Trade:
    return Trade(
        instrument=fill.order.instrument,
        side=fill.order.side,
        quantity=fill.order.quantity,
        decided_at=fill.order.decided_at,
        minute=fill.minute,
        last_trade=fill.last_trade,
        price=fill.price,
        fee=fill.fee,
    )


def _day(day: Day, stopped: Sequence[date]) -> RunDay:
    return RunDay(day.day, day.worth, day.fall, day.day in stopped)


def _notes(result: Result, left_out: Sequence[LeftOut]) -> Iterator[Note]:
    watched = result.instrument
    for out in left_out:
        yield Note(NoteKind.LEFT_OUT, watched, out.opens, out.reason)
    for refused in result.refused:
        yield Note(NoteKind.REFUSED, watched, refused.decided_at, refused.reason)
    for missed in result.attempts:
        if isinstance(missed, Missed):
            order = missed.order
            yield Note(
                NoteKind.MISSED,
                order.instrument,
                order.decided_at,
                missed.reason,
                order.side,
                order.quantity,
            )
    for flag in result.flags:
        yield Note(NoteKind.CHECK, flag.contract, flag.at, flag.reason)


def _plain(value: Any) -> Any:
    """The settings with every number as text, so that none loses a digit."""
    if isinstance(value, dict):
        return {name: _plain(each) for name, each in value.items()}
    if isinstance(value, list | tuple):
        return [_plain(each) for each in value]
    if isinstance(value, Decimal):
        return f"{value.normalize():f}"
    return value
