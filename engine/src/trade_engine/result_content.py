"""Saved results as the app gets them. The numbers are rounded to binary ones, only to be shown."""

from collections.abc import Sequence
from dataclasses import asdict
from decimal import Decimal
from itertools import groupby
from typing import Any

from trade_engine.instruments import Instrument, Option, OptionType, Share
from trade_engine.result_report import alike, uncertain
from trade_engine.result_store import Saved, Uses
from trade_engine.results import (
    MINUTE,
    NoteKind,
    Position,
    Run,
    Totals,
    positions,
    starting_cash,
)
from trade_engine.trust import Trust, overall

TRADES_SHOWN = 500
"""The latest ones. `make result` shows them all."""


def tests_content(found: Sequence[Saved], trusts: Sequence[Trust]) -> dict[str, Any]:
    groups: dict[tuple[object, ...], int] = {}
    tests = []
    for _, each in groupby(zip(found, trusts, strict=True), lambda each: each[0].number):
        pair, judged = zip(*each, strict=True)
        group = groups.setdefault(alike(pair[0].about), len(groups) + 1)
        tests.append({**_outline(pair, judged), "group": group})
    return {"tests": tests}


def test_content(
    tested: Sequence[tuple[Saved, Run]],
    used: Uses,
    problems: Sequence[str],
    trusts: Sequence[Trust],
) -> dict[str, Any]:
    first = tested[0][1]
    return {
        **_outline([saved for saved, _ in tested], trusts),
        "uses": {
            "final": used.final,
            "byRule": used.final_by_rule,
            "practice": used.practice,
        },
        "problems": list(problems),
        "leftOut": [
            {"day": f"{note.at:%Y-%m-%d}", "reason": note.reason}
            for note in first.notes
            if note.kind is NoteKind.LEFT_OUT
        ],
        "details": [_detail(run) for _, run in tested],
    }


def _outline(pair: Sequence[Saved], trusts: Sequence[Trust]) -> dict[str, Any]:
    about = pair[0].about
    return {
        "number": pair[0].number,
        "madeAt": pair[0].made_at.isoformat(),
        "rule": about.rule,
        "version": about.rule_version,
        "name": _name(about.instrument),
        "options": about.options,
        "source": about.source,
        "simulator": f"{about.simulator} {about.simulator_version}",
        "part": about.part.value,
        "from": f"{about.first:%Y-%m-%d}",
        "to": f"{about.last - MINUTE:%Y-%m-%d}",
        "final": {"from": about.final[0].isoformat(), "to": about.final[1].isoformat()},
        "runs": [{"gap": saved.about.gap.value, **_totals(saved.totals)} for saved in pair],
        "trust": _trust(trusts),
    }


def _trust(trusts: Sequence[Trust]) -> dict[str, Any]:
    worst = overall(trusts)
    return {
        "verdict": worst.verdict.value,
        "days": worst.days,
        "tries": worst.tries,
        "byRule": worst.by_rule,
        "separate": worst.separate,
        # One for each run, in the same order.
        "bars": [asdict(trust.bar) if trust.bar else None for trust in trusts],
    }


def _totals(found: Totals) -> dict[str, Any]:
    return {
        "profit": _number(found.profit),
        "trades": found.trades,
        "tooFew": found.too_few,
        "winRate": _number(found.win_rate),
        "averageGain": _number(found.average_gain),
        "averageLoss": _number(found.average_loss),
        "largestFall": float(found.largest_fall),
        "worstDay": found.worst_day.isoformat(),
        "worstDayChange": float(found.worst_day_change),
        "fees": float(found.fees),
        "gapCost": float(found.gap_cost),
    }


def _detail(run: Run) -> dict[str, Any]:
    started = starting_cash(run.about)
    every = list(positions(run))
    return {
        "gap": run.about.gap.value,
        "days": [
            {"day": day.day.isoformat(), "total": float(day.worth - started)} for day in run.days
        ],
        "stopped": sum(day.stopped for day in run.days),
        "uncertain": list(uncertain(run)),
        "trades": [_trade(position) for position in reversed(every[-TRADES_SHOWN:])],
        "allTrades": len(every),
    }


def _trade(position: Position) -> dict[str, Any]:
    bought, sold, settled = position.bought, position.sold, position.settled
    legs = [leg for leg in (bought, sold) if leg]
    end = None
    if sold:
        end = {
            "how": "sold",
            "at": sold.minute.isoformat(),
            "lastTrade": float(sold.last_trade),
            "price": float(sold.price),
        }
    elif settled:
        end = {
            "how": "expired",
            "at": settled.at.isoformat(),
            "lastTrade": float(settled.share_price),
            "price": float(settled.price),
        }
    return {
        "name": _name(bought.instrument),
        "quantity": float(bought.quantity),
        "bought": {
            "at": bought.minute.isoformat(),
            "lastTrade": float(bought.last_trade),
            "price": float(bought.price),
        },
        "end": end,
        "gapCost": float(sum((leg.gap_cost for leg in legs), Decimal(0))),
        "fees": float(sum((leg.fee for leg in legs), Decimal(0))),
        "gain": _number(position.gain),
    }


def _name(instrument: Instrument) -> str:
    if isinstance(instrument, Option):
        kind = "call" if instrument.type is OptionType.CALL else "put"
        strike = f"{instrument.strike.normalize():f}"
        return f"{instrument.underlying.symbol} {strike} {kind}, {instrument.expiry}"
    return instrument.symbol if isinstance(instrument, Share) else instrument.id


def _number(amount: Decimal | None) -> float | None:
    return None if amount is None else float(amount)
