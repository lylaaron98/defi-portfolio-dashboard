"""What's stored and what's missing from it, for the app's Price data page.

Totals cover everything. The day by day check only covers each instrument's latest days, because
checking two years takes too long for a page. Options have thousands of contracts, so they're only
counted here: `make check-options` checks them. No price is passed on, only what was found.
"""

from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

import psycopg

from trade_engine.data_check import (
    DayReport,
    Finding,
    Kind,
    checked_days,
    find_downloads,
    time_zone,
)
from trade_engine.database import Databases
from trade_engine.instruments import CryptoPair, Instrument, Option, Pool, Share, parse_id
from trade_engine.market_hours import never_closes

DAYS = 30
# Long enough to hold that many trading days, whatever holidays fall in them.
_LOOK_BACK = timedelta(days=50)
_MINUTE = timedelta(minutes=1)

_MISSING = frozenset({Kind.UNEXPLAINED, Kind.NOT_DOWNLOADED, Kind.NO_TRADES})
_AVERAGES = "The source's average is outside the minute's own high and low, so VWAP leaves it out."

_KINDS: Mapping[type[Instrument], str] = {
    Share: "Share prices",
    Option: "Option prices",
    CryptoPair: "Crypto prices",
    Pool: "Pool prices",
}


@dataclass(slots=True)
class _Stored:
    """One instrument, or every option on one share, from one source."""

    instrument: Instrument
    name: str
    source: str
    contracts: int = 0
    first: datetime | None = None
    last: datetime | None = None
    months: Counter[str] = field(default_factory=Counter)


def stored_content(databases: Databases, credits: Mapping[str, str]) -> dict[str, Any]:
    """Everything stored in every database in use. `credits` names a source in full."""
    coverage: list[dict[str, Any]] = []
    gaps: list[dict[str, Any]] = []
    odd: list[dict[str, Any]] = []
    for _, connection in databases.each:
        for stored in _everything(connection):
            key = f"{stored.source}/{stored.name}"
            reports = _latest(connection, stored)
            coverage.append(
                {
                    "id": key,
                    "name": stored.name,
                    "kind": _KINDS.get(type(stored.instrument), "Prices"),
                    "source": credits.get(stored.source) or stored.source,
                    "zone": "New York" if _in_new_york(stored.instrument) else "UTC",
                    "contracts": stored.contracts,
                    "first": _day(stored.first, stored.instrument),
                    "last": _day(stored.last, stored.instrument),
                    "prices": stored.months.total(),
                    "months": [
                        {"month": month, "prices": count}
                        for month, count in sorted(stored.months.items())
                    ],
                    "days": [_day_content(report) for report in reports],
                }
            )
            for report in reports:
                missing, strange = _findings(report)
                about = {"instrument": key, "name": stored.name, "day": report.day.isoformat()}
                gaps += [about | each for each in missing]
                odd += [about | each for each in strange]
    return {"coverage": coverage, "gaps": gaps, "odd": odd}


def stored_mark(databases: Databases) -> tuple[object, ...]:
    """Changes whenever a download starts, finishes or is deleted, so it says when to look again."""
    return tuple(
        connection.execute(
            "SELECT count(*), max(id), max(finished_at), count(finished_at) FROM engine.download"
        ).fetchone()
        for _, connection in databases.each
    )


def _everything(connection: psycopg.Connection) -> list[_Stored]:
    """Everything with a price or a download, with how many prices each month has."""
    pools = {
        (name, source): f"{base}/{quote} {fee * 100:.2f}%"
        for name, source, base, quote, fee in connection.execute(
            "SELECT name, source, base_name, quote_name, fee FROM engine.pool"
            " JOIN engine.instrument ON id = instrument_id"
        )
    }
    found: dict[tuple[str, str], _Stored] = {}
    rows = connection.execute(
        "SELECT name, source, NULL, NULL, NULL, 0 FROM ("
        "  SELECT DISTINCT instrument_id, source FROM engine.download WHERE seconds = 60"
        " ) AS asked JOIN engine.instrument ON id = instrument_id"
        " UNION ALL"
        " SELECT name, source, month, first, last, prices FROM ("
        "  SELECT instrument_id, source, to_char(starts_at, 'YYYY-MM') AS month,"
        "   min(starts_at) AS first, max(starts_at) AS last, count(*) AS prices"
        "  FROM engine.price WHERE seconds = 60 AND kind = 'trade'"
        "  GROUP BY instrument_id, source, month"
        " ) AS held JOIN engine.instrument ON id = instrument_id"
        " ORDER BY name, source"
    ).fetchall()
    contracts: dict[tuple[str, str], set[str]] = {}
    for name, source, month, first, last, prices in rows:
        instrument = parse_id(name)
        shown = _name(instrument, pools.get((name, source)))
        stored = found.setdefault((shown, source), _Stored(instrument, shown, source))
        if not prices:
            continue
        if isinstance(instrument, Option):
            contracts.setdefault((shown, source), set()).add(name)
        stored.first = min(stored.first or first, first)
        stored.last = max(stored.last or last, last)
        stored.months[month] += prices
    for key, names in contracts.items():
        found[key].contracts = len(names)
    order = list(_KINDS)
    return sorted(
        found.values(),
        key=lambda each: (
            order.index(type(each.instrument)) if type(each.instrument) in order else len(order),
            each.name,
            each.source,
        ),
    )


def _name(instrument: Instrument, pool: str | None) -> str:
    match instrument:
        case Share(symbol=symbol):
            return symbol
        case Option(underlying=Share(symbol=symbol)):
            return f"{symbol} options"
        case CryptoPair(base=base, quote=quote):
            return f"{base}/{quote}"
        case _:
            return pool or instrument.id


def _latest(connection: psycopg.Connection, stored: _Stored) -> list[DayReport]:
    """The latest days that were asked for, oldest first."""
    instrument = stored.instrument
    if isinstance(instrument, Option):
        return []
    downloads = find_downloads(connection, stored.source, instrument)
    if downloads is None:
        return []
    last = (downloads.end - _MINUTE).astimezone(time_zone(instrument)).date()
    # An overnight price belongs to the day after, which can be later than the last date.
    back = timedelta(days=DAYS) if never_closes(instrument) else _LOOK_BACK
    only = last - back, last + timedelta(days=1)
    found = checked_days(connection, stored.source, instrument, only=only)
    return [report for report, _ in found][-DAYS:]


def _day_content(report: DayReport) -> dict[str, Any]:
    during = sum(
        finding.minutes
        for finding in report.findings
        if finding.kind is Kind.NO_TRADES and _in_main_session(report, finding)
    )
    return {
        "day": report.day.isoformat(),
        "state": "skipped" if report.skip else "quiet" if during else "complete",
        "stored": report.stored,
        "expected": report.expected,
        "notes": list(report.notes),
    }


def _findings(report: DayReport) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """What's missing, then what looks odd. One that comes again on the same day is only counted.

    A share going quiet outside its main session is normal and happens every day, so it's left out.
    """
    groups: dict[tuple[Kind, str], list[Finding]] = {}
    for finding in report.findings:
        if finding.kind is Kind.NO_TRADES and not _in_main_session(report, finding):
            continue
        reason = _AVERAGES if finding.kind is Kind.AVERAGE else finding.reason
        groups.setdefault((finding.kind, reason), []).append(finding)
    zone = time_zone(report.instrument)
    missing: list[dict[str, Any]] = []
    odd: list[dict[str, Any]] = []
    for (kind, reason), found in groups.items():
        ends = found[-1].starts_at + found[-1].minutes * _MINUTE
        content = {
            "from": f"{found[0].starts_at.astimezone(zone):%H:%M}",
            "to": f"{ends.astimezone(zone):%H:%M}",
            "minutes": sum(finding.minutes for finding in found),
            "times": len(found),
            "what": str(kind),
            "reason": reason,
            "skip": report.skip and kind not in (Kind.NO_TRADES, Kind.ODD, Kind.AVERAGE),
        }
        (missing if kind in _MISSING else odd).append(content)
    return missing, odd


def _in_main_session(report: DayReport, finding: Finding) -> bool:
    session = report.session
    return session is not None and session.opens <= finding.starts_at < session.closes


def _in_new_york(instrument: Instrument) -> bool:
    return isinstance(instrument, Share | Option)


def _day(moment: datetime | None, instrument: Instrument) -> str | None:
    day: date | None = moment.astimezone(time_zone(instrument)).date() if moment else None
    return day.isoformat() if day else None
