"""The whole download command, against a stand-in for Massive with SYNTHETIC prices."""

import os
import zipfile
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import psycopg
import pytest
from massive_server import KEY, MINUTE, SyntheticMassive, has_trades

from trade_engine import __main__ as commands
from trade_engine.adapters.massive import client
from trade_engine.database import connect


@pytest.fixture
def committed(database: psycopg.Connection, empty_database: str) -> Iterator[psycopg.Connection]:
    """The command opens its own connection, so this one has to save for real and clean up."""
    with connect(os.environ) as connection:
        connection.autocommit = True
        assert connection.info.dbname == empty_database
        yield connection
        connection.execute("TRUNCATE engine.price, engine.download, engine.instrument CASCADE")


def use(server: SyntheticMassive, monkeypatch: pytest.MonkeyPatch, key: str = KEY) -> None:
    monkeypatch.setenv("PRICE_SOURCE", "massive")
    monkeypatch.setenv("MASSIVE_API_KEY", key)
    monkeypatch.setattr(client.Client, "from_settings", lambda env: server.client(env[client.KEY]))


def stored(connection: psycopg.Connection, name: str) -> list[int]:
    rows = connection.execute(
        "SELECT starts_at FROM engine.price JOIN engine.instrument ON id = instrument_id"
        " WHERE name = %s ORDER BY 1",
        (name,),
    ).fetchall()
    return [int(at.timestamp() * 1000) for (at,) in rows]


def test_stopping_halfway_and_restarting_leaves_no_gaps_or_repeats(
    committed: psycopg.Connection,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    data_folder: Path,
) -> None:
    broken = SyntheticMassive(page=1000, fail=lambda number: 403 if number > 30 else None)
    use(broken, monkeypatch)
    assert commands.main(["download"]) == 1
    halfway = len(stored(committed, "share:US:QQQ"))
    assert halfway > 0
    assert stored(committed, "share:US:SPY") == []

    working = SyntheticMassive(page=1000)
    use(working, monkeypatch)
    assert commands.main(["download"]) == 0
    first, last = working.source().available(datetime.now(UTC))
    start, end = (int(moment.timestamp() * 1000) for moment in (first, last))
    expected = [at for at in range(start, end, MINUTE) if has_trades(at)]
    assert stored(committed, "share:US:QQQ") == expected
    assert stored(committed, "share:US:SPY") == expected
    assert halfway < len(expected)
    assert not any("/QQQ/" in path and f"/{start}/" in path for path in working.paths)

    asked = len(working.paths)
    assert commands.main(["download"]) == 0
    assert len(working.paths) == asked

    shown = "".join(capsys.readouterr())
    assert "into the LOCAL database" in shown
    assert f"share:US:SPY: {len(expected):,} prices, from {first.year}-" in shown
    assert "nothing new to download" in shown

    # The key is in nothing that was shown, stored in the database or kept as a file.
    records = committed.execute("SELECT download::text FROM engine.download").fetchall()
    files = [path for path in data_folder.rglob("*") if path.is_file()]
    assert files
    kept = [
        archive.read(name)
        for path in files
        for archive in [zipfile.ZipFile(path)]
        for name in archive.namelist()
    ]
    assert KEY not in shown + str(records) + str(files)
    assert not any(KEY.encode() in part for part in kept)


def test_a_refused_key_is_explained_without_showing_it(
    committed: psycopg.Connection,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    use(SyntheticMassive(), monkeypatch, key="SYNTHETIC-wrong")
    assert commands.main(["download"]) == 1
    shown = "".join(capsys.readouterr())
    assert "refused the key" in shown
    assert "SYNTHETIC-wrong" not in shown
    row = committed.execute("SELECT status, problem FROM engine.download").fetchone()
    assert row is not None
    assert row[0] == "failed"
    assert "SYNTHETIC-wrong" not in row[1]
