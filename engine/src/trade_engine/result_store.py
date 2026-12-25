"""Saves results in the main database, reads them back, and finds the prices they used."""

import json
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from functools import cache
from typing import Any

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from trade_engine.costs import GapSize, Side
from trade_engine.database import Databases, open_databases
from trade_engine.final_check import Part
from trade_engine.instruments import Instrument, Share, parse_id
from trade_engine.price_store import instrument_ids
from trade_engine.results import MINUTE, About, Note, NoteKind, Run, RunDay, Totals, Trade, totals
from trade_engine.simulator import Settled
from trade_engine.trust import Judge, Tried, Trust

# The result's own columns that hold its totals, in the same words.
_TOTALS = tuple(Totals.__dataclass_fields__)


@dataclass(frozen=True, slots=True)
class Saved:
    """A result's outline, without its trades."""

    number: int
    """The test's number. The narrow and wide runs of one test share it."""
    made_at: datetime
    about: About
    totals: Totals
    """As they were worked out when it was saved."""
    run: int
    """This run's own number. The first run of a test has the test's."""


@dataclass(frozen=True, slots=True)
class Uses:
    """How many tests have used some dates."""

    final: int
    """Final checks, by any rule."""
    final_by_rule: int
    """Final checks by one rule, whatever its version."""
    practice: int
    """Other tests that reached into these dates, from when they weren't kept apart."""


def check_ready(connection: psycopg.Connection) -> None:
    """Find out that a table or column is missing before a long test, and not after it."""
    connection.execute("SELECT first_run_id FROM engine.run LIMIT 0")


def save_test(connection: psycopg.Connection, runs: Sequence[Run]) -> int:
    """Save every run of one test or, if anything goes wrong, none. Gives the test's number."""
    first: int | None = None
    with connection.transaction(), connection.cursor() as cursor:
        ids = instrument_ids(cursor, {each for run in runs for each in _instruments(run)})
        for run in runs:
            number = _save_run(cursor, run, ids, first)
            first = first or number
    assert first is not None  # noqa: S101 - a test has at least one run
    return first


def list_tests(connection: psycopg.Connection, rule: str | None = None) -> list[Saved]:
    """Every saved result, newest first, with a test's narrow run before its wide one."""
    return _outlines(
        connection,
        "WHERE %(rule)s::text IS NULL OR rule = %(rule)s"
        " ORDER BY coalesce(first_run_id, run.id) DESC, run.id",
        {"rule": rule},
    )


def load_test(connection: psycopg.Connection, number: int) -> list[tuple[Saved, Run]]:
    """Every run of one test, or nothing if there's no such test."""
    where = "WHERE run.id = %(number)s OR first_run_id = %(number)s ORDER BY run.id"
    found = _outlines(connection, where, {"number": number})
    if not found or found[0].number != number:
        return []
    rows = connection.execute(
        "SELECT id, last_price FROM engine.run WHERE id = %(number)s OR first_run_id = %(number)s"
        " ORDER BY id",
        {"number": number},
    ).fetchall()
    return [
        (saved, _load_run(connection, run_id, saved.about, last_price))
        for saved, (run_id, last_price) in zip(found, rows, strict=True)
    ]


def uses(connection: psycopg.Connection, about: About) -> Uses:
    """How often this result's final-check dates have been used, with prices from its source."""
    row = connection.execute(
        "SELECT count(*) FILTER (WHERE part = 'final'),"
        " count(*) FILTER (WHERE part = 'final' AND rule = %(rule)s),"
        " count(*) FILTER (WHERE part = 'practice')"
        " FROM engine.run JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE first_run_id IS NULL AND name = %(name)s AND source = %(source)s"
        # It ends as its last minute does, which for crypto is already the next day.
        " AND (covers_to AT TIME ZONE 'UTC' - interval '1 second')::date >= %(first)s"
        " AND (covers_from AT TIME ZONE 'UTC')::date <= %(last)s",
        {
            "rule": about.rule,
            "name": about.instrument.id,
            "source": about.source,
            "first": about.final[0],
            "last": about.final[1],
        },
    ).fetchone()
    assert row is not None  # noqa: S101
    return Uses(*row)


def trust_in(connection: psycopg.Connection, found: Sequence[Saved]) -> list[Trust]:
    """How far to trust each of these, going by every try that's saved now, later ones too."""
    if not found:
        return []
    tries = _load_tries(connection, {saved.about.instrument.id for saved in found})
    judge = Judge(tries.values())
    return [judge.judge(tries[saved.run], saved.totals, saved.about.part) for saved in found]


def _load_tries(connection: psycopg.Connection, names: set[str]) -> dict[int, Tried]:
    rows = connection.execute(
        "SELECT run.id, rule, rule_version, settings, name, source, gap,"
        " array_agg(day ORDER BY day), array_agg(worth::float8 ORDER BY day)"
        " FROM engine.run JOIN engine.instrument ON instrument.id = instrument_id"
        " JOIN engine.run_day ON run_id = run.id"
        " WHERE name = ANY(%s) GROUP BY run.id, name ORDER BY run.id",
        (list(names),),
    )
    tries = {}
    for number, rule, version, settings, name, source, gap, days, worths in rows:
        before = [float(settings["account"]["starting_cash"]), *worths]
        tries[number] = Tried(
            rule=rule,
            way=(version, json.dumps(settings, sort_keys=True)),
            pool=(name, source, gap),
            days={day: worth - was for day, was, worth in zip(days, before, worths, strict=False)},
        )
    return tries


type Moment = tuple[Instrument, datetime]
"""An instrument, and when one of its minutes began."""


def moments_used(run: Run) -> dict[Moment, Decimal | None]:
    """Every minute a result depends on, with the price it used. None if it only saw that minute.

    A trade uses the minute it filled in. The one before made the rule decide.
    """
    found: dict[Moment, Decimal | None] = {}
    watched = run.about.instrument
    for trade in run.trades:
        found.setdefault((watched, trade.decided_on), None)
        found[trade.instrument, trade.minute] = trade.last_trade
    if run.last_price is not None:
        held = run.trades[-1].instrument
        found[held, run.about.last - MINUTE] = run.last_price
    return found


def settled_with(run: Run) -> dict[Moment, Decimal]:
    """The share's last minute for each option that expired, with its price to the cent."""
    watched = run.about.instrument
    return {(watched, settled.at - MINUTE): settled.share_price for settled in run.settled}


def stored_closes(
    databases: Databases, source: str, wanted: Iterable[Moment]
) -> dict[Moment, Decimal]:
    """What's stored now for each of these minutes. One that isn't stored is left out."""
    split: dict[psycopg.Connection, dict[tuple[str, datetime], Moment]] = {}
    for instrument, starts_at in wanted:
        part = split.setdefault(databases.holding(instrument), {})
        part[instrument.id, starts_at] = instrument, starts_at
    found: dict[Moment, Decimal] = {}
    for connection, moments in split.items():
        rows = connection.execute(
            "SELECT name, price.starts_at, close"
            " FROM unnest(%s::text[], %s::timestamptz[]) AS used (name, at)"
            " JOIN engine.instrument USING (name)"
            " JOIN engine.price ON instrument_id = instrument.id"
            " AND price.starts_at = at"
            " WHERE source = %s AND kind = 'trade' AND seconds = 60",
            ([name for name, _ in moments], [at for _, at in moments], source),
        ).fetchall()
        found.update({moments[name, starts_at]: close for name, starts_at, close in rows})
    return found


def stored_now(
    env: Mapping[str, str], connection: psycopg.Connection, tested: Sequence[tuple[Saved, Run]]
) -> dict[Moment, Decimal]:
    """What's stored now for every minute a test used. A share alone needs just the main one."""
    runs = [run for _, run in tested]
    wanted = {moment for run in runs for moment in (*moments_used(run), *settled_with(run))}
    source = runs[0].about.source
    if any(not isinstance(instrument, Share) for instrument, _ in wanted):
        with open_databases(env) as databases:
            return stored_closes(databases, source, wanted)
    return stored_closes(Databases(connection, None), source, wanted)


# Saving


def _instruments(run: Run) -> set[Instrument]:
    return {
        run.about.instrument,
        *(trade.instrument for trade in run.trades),
        *(settled.contract for settled in run.settled),
        *(note.instrument for note in run.notes),
    }


def _save_run(
    cursor: psycopg.Cursor, run: Run, ids: Mapping[Instrument, int], first: int | None
) -> int:
    about, worked_out = run.about, totals(run)
    row = {
        "first_run_id": first,
        "rule": about.rule,
        "rule_version": about.rule_version,
        "simulator": about.simulator,
        "simulator_version": about.simulator_version,
        "source": about.source,
        "instrument_id": ids[about.instrument],
        "price_kind": "trade",  # The only kind a simulator is given.
        "gap": about.gap.value,
        "part": about.part.value,
        "final_from": about.final[0],
        "final_to": about.final[1],
        "covers_from": about.first,
        "covers_to": about.last,
        "settings": Jsonb(about.settings),
        "fingerprint": about.fingerprint,
        "last_price": run.last_price,
        **{name: getattr(worked_out, name) for name in _TOTALS},
    }
    cursor.execute(
        sql.SQL("INSERT INTO engine.run ({}, finished_at) VALUES ({}, now()) RETURNING id").format(
            sql.SQL(", ").join(map(sql.Identifier, row)),
            sql.SQL(", ").join(sql.Placeholder() * len(row)),
        ),
        list(row.values()),
    )
    saved = cursor.fetchone()
    assert saved is not None  # noqa: S101
    number = int(saved[0])
    _copy(
        cursor,
        "run_trade (run_id, instrument_id, side, quantity, decided_at, filled_at, last_trade,"
        " price, gap_cost, fee)",
        (
            (
                number,
                ids[trade.instrument],
                trade.side.value,
                trade.quantity,
                trade.decided_at,
                trade.minute,
                trade.last_trade,
                trade.price,
                trade.gap_cost,
                trade.fee,
            )
            for trade in run.trades
        ),
    )
    _copy(
        cursor,
        "run_settlement (run_id, instrument_id, quantity, settled_at, share_price, price)",
        (
            (number, ids[each.contract], each.quantity, each.at, each.share_price, each.price)
            for each in run.settled
        ),
    )
    _copy(
        cursor,
        "run_day (run_id, day, worth, fall, stopped)",
        ((number, day.day, day.worth, day.fall, day.stopped) for day in run.days),
    )
    _copy(
        cursor,
        "run_note (run_id, instrument_id, kind, noted_at, reason, side, quantity)",
        (
            (
                number,
                ids[note.instrument],
                note.kind.value,
                note.at,
                note.reason,
                note.side.value if note.side else None,
                note.quantity,
            )
            for note in run.notes
        ),
    )
    return number


def _copy(cursor: psycopg.Cursor, table: str, rows: Iterable[Sequence[object]]) -> None:
    with cursor.copy(f"COPY engine.{table} FROM STDIN".encode()) as copy:
        for row in rows:
            copy.write_row(row)


# Reading back


def _outlines(
    connection: psycopg.Connection, where: str, values: Mapping[str, object]
) -> list[Saved]:
    query = (
        "SELECT run.*, name FROM engine.run"  # noqa: S608 - `where` is only ever from above
        f" JOIN engine.instrument ON instrument.id = instrument_id {where}"
    )
    with connection.cursor(row_factory=dict_row) as cursor:
        return [_outline(row) for row in cursor.execute(query.encode(), values)]


def _outline(row: Mapping[str, Any]) -> Saved:
    about = About(
        rule=row["rule"],
        rule_version=row["rule_version"],
        simulator=row["simulator"],
        simulator_version=row["simulator_version"],
        source=row["source"],
        instrument=parse_id(row["name"]),
        gap=GapSize(row["gap"]),
        part=Part(row["part"]),
        final=(row["final_from"], row["final_to"]),
        first=row["covers_from"],
        last=row["covers_to"],
        settings=row["settings"],
        fingerprint=row["fingerprint"],
    )
    return Saved(
        number=row["first_run_id"] or row["id"],
        made_at=row["started_at"],
        about=about,
        totals=Totals(**{name: row[name] for name in _TOTALS}),
        run=row["id"],
    )


def _load_run(
    connection: psycopg.Connection, run_id: int, about: About, last_price: Decimal | None
) -> Run:
    instrument = cache(parse_id)

    def rows(table: str, columns: str) -> list[tuple[Any, ...]]:
        query = (
            f"SELECT name, {columns} FROM engine.{table} AS each"  # noqa: S608 - only the names below
            " JOIN engine.instrument ON instrument.id = instrument_id"
            " WHERE run_id = %s ORDER BY each.id"
        )
        found = connection.execute(query.encode(), (run_id,))
        return [(instrument(name), *rest) for name, *rest in found]

    return Run(
        about=about,
        trades=tuple(
            Trade(
                instrument=traded,
                side=Side(side),
                quantity=quantity,
                decided_at=decided_at,
                minute=minute,
                last_trade=last_trade,
                price=price,
                fee=fee,
            )
            for traded, side, quantity, decided_at, minute, last_trade, price, fee in rows(
                "run_trade", "side, quantity, decided_at, filled_at, last_trade, price, fee"
            )
        ),
        settled=tuple(
            Settled(*row)
            for row in rows("run_settlement", "quantity, settled_at, share_price, price")
        ),
        days=tuple(
            RunDay(*row)
            for row in connection.execute(
                "SELECT day, worth, fall, stopped FROM engine.run_day WHERE run_id = %s"
                " ORDER BY day",
                (run_id,),
            )
        ),
        notes=tuple(
            Note(NoteKind(kind), about_what, at, reason, Side(side) if side else None, quantity)
            for about_what, kind, at, reason, side, quantity in rows(
                "run_note", "kind, noted_at, reason, side, quantity"
            )
        ),
        last_price=last_price,
    )
