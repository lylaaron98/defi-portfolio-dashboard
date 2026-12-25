"""Shares in the hosted database and options in the local one, with SYNTHETIC prices.

The hosted one is a stand-in on this computer. See `hosted_and_local` in conftest.py.
"""

import os
from datetime import date, datetime

import psycopg
import pytest

from trade_engine import __main__ as commands
from trade_engine.adapters.sample import SampleSource
from trade_engine.database import connect_for, open_databases
from trade_engine.instruments import CryptoPair, Instrument, Option, Share
from trade_engine.originals import open_store
from trade_engine.sources import RebuildError, keep_and_list, keep_and_save, rebuild

type Pair = tuple[psycopg.Connection, psycopg.Connection]

LOCAL_SETTINGS = ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB")


def names(connection: psycopg.Connection) -> set[str]:
    rows = connection.execute(
        "SELECT DISTINCT split_part(name, ':', 1) FROM engine.price"
        " JOIN engine.instrument ON id = instrument_id"
    ).fetchall()
    return {name for (name,) in rows}


def count(connection: psycopg.Connection) -> int:
    row = connection.execute("SELECT count(*) FROM engine.price").fetchone()
    assert row is not None
    return int(row[0])


def fill() -> None:
    """Save the sample's share prices and options where each belongs."""
    source, store = SampleSource(), open_store(os.environ)
    share = Share("SPY")
    options = keep_and_list(store, source, share, date(2026, 1, 7))
    assert options
    wanted: list[Instrument] = [share, *options]
    start, end = source.available(datetime.now().astimezone())
    with open_databases(os.environ) as databases:
        for instrument in wanted:
            for original in source.fetch(instrument, start, end):
                keep_and_save(databases.holding(instrument), store, source.read, original)


@pytest.fixture
def filled(hosted_and_local: Pair) -> Pair:
    fill()
    return hosted_and_local


def test_each_price_is_in_its_own_database(filled: Pair) -> None:
    hosted, local = filled
    assert names(hosted) == {"share"}
    assert names(local) == {"option"}


def test_one_database_is_opened_for_what_it_holds(hosted_and_local: Pair) -> None:
    def opened(*kinds: type[Instrument]) -> tuple[str, str]:
        with connect_for(os.environ, kinds) as (where, connection):
            return where, connection.info.dbname

    hosted, local = (connection.info.dbname for connection in hosted_and_local)
    assert opened(Share) == ("hosted", hosted)
    assert opened(CryptoPair) == opened(CryptoPair, Option) == ("local", local)
    with pytest.raises(ValueError, match="ask for each alone"):
        opened(Share, CryptoPair)


def test_a_rebuild_puts_every_price_back_where_it_belongs(
    filled: Pair, capsys: pytest.CaptureFixture[str]
) -> None:
    hosted, local = filled
    before = count(hosted), count(local)
    hosted.execute("DELETE FROM engine.price")
    # As if the options had been stored in the wrong one before the two were split.
    with open_databases({**os.environ, "HOSTED_DATABASE_URL": ""}) as single:
        rebuild(single, open_store(os.environ), {"sample": SampleSource.read}, lambda _: False)
    assert names(local) == {"share", "option"}
    assert commands.main(["rebuild"]) == 0
    assert (names(hosted), names(local)) == ({"share"}, {"option"})
    assert (count(hosted), count(local)) == before
    shown = capsys.readouterr().out
    assert "in the hosted database" in shown
    assert "in the local database" in shown


def test_a_rebuild_that_fails_changes_neither(filled: Pair) -> None:
    hosted, local = filled
    before = count(hosted), count(local)
    max(open_store(os.environ).folder("sample").glob("*.zip")).unlink()
    with open_databases(os.environ) as databases, pytest.raises(RebuildError):
        rebuild(databases, open_store(os.environ), {"sample": SampleSource.read}, lambda _: False)
    assert (count(hosted), count(local)) == before


def test_deleting_a_source_clears_both(
    filled: Pair, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    hosted, local = filled
    shares, options = count(hosted), count(local)
    monkeypatch.setattr("builtins.input", lambda _: "sample")
    assert commands.main(["delete-source", "sample"]) == 0
    assert (count(hosted), count(local)) == (0, 0)
    shown = capsys.readouterr().out
    assert f"Prices: {shares:,}," in shown
    assert f"Prices: {options:,}," in shown
    assert "in the HOSTED database" in shown
    assert "in the LOCAL database" in shown


def test_options_are_refused_and_never_hosted_without_a_local_database(
    filled: Pair, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    hosted, _ = filled
    before = count(hosted)
    for name in LOCAL_SETTINGS:
        monkeypatch.delenv(name)
    assert commands.main(["rebuild"]) == 1
    assert "Option prices are kept in the local database" in capsys.readouterr().err
    assert count(hosted) == before
    assert names(hosted) == {"share"}
    monkeypatch.setenv("PRICE_SOURCE", "sample")
    assert commands.main(["download-options"]) == 1
    assert "POSTGRES_PASSWORD" in capsys.readouterr().err
    assert commands.main() == 0
    assert "local database, which isn't set up yet" in capsys.readouterr().out
