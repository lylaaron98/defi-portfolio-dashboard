"""Rebuilding and deleting, with SYNTHETIC responses from two made-up sources."""

import json
import os
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import psycopg
import pytest

from trade_engine import __main__ as commands
from trade_engine import database as databases
from trade_engine.database import Databases, connect
from trade_engine.instruments import Share
from trade_engine.originals import Original, OriginalError, OriginalStore, open_store
from trade_engine.price_source import Reader
from trade_engine.prices import Price, PriceError, PriceKind
from trade_engine.sources import (
    RebuildError,
    Rebuilt,
    delete_source,
    holdings,
    keep_and_save,
    rebuild,
)

START = datetime(2028, 1, 3, 14, 30, tzinfo=UTC)


def read(original: Original) -> Iterable[Price]:
    """Bodies are a list of [minute, close]."""
    for minute, close in json.loads(original.body, parse_float=Decimal, parse_int=Decimal):
        starts_at = START + timedelta(minutes=int(minute))
        yield Price(
            instrument=Share("SPY"),
            source=original.source,
            kind=PriceKind.TRADE,
            starts_at=starts_at,
            known_at=starts_at + timedelta(minutes=1),
            open=close,
            high=close,
            low=close,
            close=close,
        )


READERS: dict[str, Reader] = {"sample": read, "other": read}


def response(body: str, source: str = "sample") -> Original:
    return Original(source=source, request="/bars/SPY", received_at=START, body=body.encode())


def never(_: Sequence[Rebuilt]) -> bool:
    pytest.fail("Nothing would be lost, so it shouldn't ask.")


def one(connection: psycopg.Connection) -> Databases:
    """The usual case, where a single local database holds everything."""
    return Databases(connection, connection)


def rows(database: psycopg.Connection, source: str | None = None) -> list[tuple[object, ...]]:
    """Every column of every price, exactly as the database holds it."""
    return database.execute(
        "SELECT price.*, name FROM engine.price JOIN engine.instrument ON id = instrument_id"
        " WHERE %(source)s::text IS NULL OR source = %(source)s"
        " ORDER BY source, starts_at",
        {"source": source},
    ).fetchall()


@pytest.fixture
def store(data_folder: Path) -> OriginalStore:
    return open_store(os.environ)


def fill(connection: psycopg.Connection, store: OriginalStore) -> None:
    for original in (
        response("[[0, 10.10], [1, 10.2]]"),
        response("[[0, 20.5]]", "other"),
        response("[[1, 10.25], [2, 0.000000000000012345678901]]"),  # Corrects minute 1.
    ):
        keep_and_save(connection, store, read, original)
    connection.execute(
        "INSERT INTO engine.download (source, instrument_id, seconds, covers_from, covers_to,"
        " status, finished_at) SELECT source, id, 60, '2028-01-03Z', '2028-01-04Z', 'done', now()"
        " FROM engine.instrument, unnest(ARRAY['sample', 'other']) AS source"
    )


@pytest.fixture
def saved(database: psycopg.Connection, store: OriginalStore) -> psycopg.Connection:
    fill(database, store)
    return database


@pytest.mark.parametrize("damage", ["DELETE FROM engine.price", "UPDATE engine.price SET trades=9"])
def test_rebuilding_gives_exactly_the_same_prices(
    saved: psycopg.Connection, store: OriginalStore, damage: str
) -> None:
    before = rows(saved)
    assert len(before) == 4
    rebuild(one(saved), store, READERS, never)
    assert rows(saved) == before
    saved.execute(damage.encode())
    assert rows(saved) != before
    rebuild(one(saved), store, READERS, never)
    assert rows(saved) == before


def test_a_refused_response_is_kept_and_skipped_again(
    saved: psycopg.Connection, store: OriginalStore
) -> None:
    before = rows(saved)
    with pytest.raises(PriceError, match="two different prices"):
        keep_and_save(saved, store, read, response("[[5, 1], [5, 2]]"))
    results = {result.source: result for result in rebuild(one(saved), store, READERS, never)}
    assert rows(saved) == before
    assert results["sample"].originals == 3
    assert [refused.path.name for refused in results["sample"].refused] == ["00000003.zip"]


def test_a_reader_cannot_save_prices_under_another_source(
    saved: psycopg.Connection, store: OriginalStore
) -> None:
    def wrong(original: Original) -> Iterable[Price]:
        return [replace(price, source="other") for price in read(original)]

    with pytest.raises(PriceError, match="another source"):
        keep_and_save(saved, store, wrong, response("[[9, 1]]"))


def test_prices_without_originals_are_left_alone(
    saved: psycopg.Connection, store: OriginalStore
) -> None:
    """Such as when the folder is on a drive that isn't plugged in."""
    before = rows(saved)
    store.delete("sample")
    assert [result.source for result in rebuild(one(saved), store, READERS, never)] == ["other"]
    assert rows(saved) == before


@pytest.mark.parametrize("accept", [True, False])
def test_losing_prices_needs_a_yes(
    saved: psycopg.Connection, store: OriginalStore, accept: bool
) -> None:
    before = rows(saved)
    next(store.folder("sample").glob("*2.zip")).unlink()
    if accept:
        rebuild(one(saved), store, READERS, lambda _: True)
        assert len(rows(saved, "sample")) == 2
    else:
        with pytest.raises(RebuildError, match="Cancelled"):
            rebuild(one(saved), store, READERS, lambda _: False)
        assert rows(saved) == before


def test_a_rebuild_that_fails_changes_nothing(
    saved: psycopg.Connection, store: OriginalStore
) -> None:
    before = rows(saved)
    with pytest.raises(RebuildError, match="sample"):
        rebuild(one(saved), store, {"other": read}, never)
    max(store.folder("sample").glob("*.zip")).write_bytes(b"damaged")
    with pytest.raises(OriginalError):
        rebuild(one(saved), store, READERS, never)
    assert rows(saved) == before


def test_deleting_inside_a_transaction_is_refused(
    saved: psycopg.Connection, store: OriginalStore
) -> None:
    with pytest.raises(ValueError, match="autocommit"):
        delete_source(one(saved), store, "sample")
    assert not holdings(one(saved), store, "sample").empty


# The commands open their own connection, so these tests save for real and tidy up afterwards.


@pytest.fixture
def committed(
    database: psycopg.Connection, store: OriginalStore, monkeypatch: pytest.MonkeyPatch
) -> Iterator[psycopg.Connection]:
    monkeypatch.setattr(commands, "READERS", READERS)
    with connect(os.environ) as connection:
        connection.autocommit = True
        fill(connection, store)
        yield connection
        connection.execute("TRUNCATE engine.price, engine.download, engine.instrument CASCADE")


def answer(monkeypatch: pytest.MonkeyPatch, text: str | None) -> list[str]:
    asked = []

    def reply(question: str) -> str:
        asked.append(question)
        if text is None:
            raise EOFError
        return text

    monkeypatch.setattr("builtins.input", reply)
    return asked


def test_deleting_one_source_leaves_the_others_alone(
    committed: psycopg.Connection, store: OriginalStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    other = rows(committed, "other"), holdings(one(committed), store, "other")
    answer(monkeypatch, "sample")
    assert commands.main(["delete-source", "sample"]) == 0
    assert holdings(one(committed), store, "sample").empty
    assert not store.folder("sample").exists()
    assert (rows(committed, "other"), holdings(one(committed), store, "other")) == other
    assert not other[1].empty


@pytest.mark.parametrize("reply", [None, "", "y", "yes", "other"])
def test_deleting_shows_what_will_go_and_needs_the_name(
    committed: psycopg.Connection,
    store: OriginalStore,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    reply: str | None,
) -> None:
    before = rows(committed), holdings(one(committed), store, "sample")
    asked = answer(monkeypatch, reply)
    assert commands.main(["delete-source", "sample"]) == 1
    assert len(asked) == 1
    shown = capsys.readouterr().out
    assert "Originals: 2 " in shown
    assert str(store.folder("sample")) in shown
    assert "Prices: 3, from 2028-01-03 to 2028-01-03" in shown
    assert "in the LOCAL database" in shown
    assert "Download records: 1" in shown
    assert "Nothing was deleted" in shown
    assert (rows(committed), holdings(one(committed), store, "sample")) == before


def test_the_question_names_the_hosted_database_when_it_is_in_use(
    committed: psycopg.Connection,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    local = dict(os.environ)
    for name in ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"):
        monkeypatch.delenv(name)
    monkeypatch.setattr(databases, "connect", lambda _: connect(local))
    monkeypatch.setenv("HOSTED_DATABASE_URL", "SYNTHETIC-pw")
    answer(monkeypatch, "")
    commands.main(["delete-source", "sample"])
    shown = capsys.readouterr().out
    assert "in the HOSTED database" in shown
    assert "SYNTHETIC-pw" not in shown


@pytest.mark.usefixtures("committed")
def test_an_unknown_source_is_never_asked_about(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    asked = answer(monkeypatch, "smaple")
    assert commands.main(["delete-source", "smaple"]) == 1
    assert commands.main(["delete-source", "../sample"]) == 1
    assert asked == []
    assert "Nothing from smaple" in capsys.readouterr().out


def test_originals_stay_if_the_database_refuses_the_delete(
    committed: psycopg.Connection, store: OriginalStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = rows(committed), holdings(one(committed), store, "sample")
    committed.execute("CREATE RULE stop AS ON DELETE TO engine.download DO INSTEAD SELECT 1/0")
    try:
        answer(monkeypatch, "sample")
        assert commands.main(["delete-source", "sample"]) == 1
    finally:
        committed.execute("DROP RULE stop ON engine.download")
    assert (rows(committed), holdings(one(committed), store, "sample")) == before


def test_the_rebuild_command_repairs_the_table(
    committed: psycopg.Connection, capsys: pytest.CaptureFixture[str]
) -> None:
    before = rows(committed)
    committed.execute("DELETE FROM engine.price WHERE source = 'sample'")
    assert commands.main(["rebuild"]) == 0
    assert rows(committed) == before
    shown = capsys.readouterr().out
    assert "in the local database" in shown
    assert "sample: 3 prices from 2 originals." in shown
