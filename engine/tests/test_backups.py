"""Backing up and restoring, with SYNTHETIC prices, results and private files."""

import os
import shutil
import zipfile
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from simulations import MINUTE, OPENS
from test_two_databases import fill

from trade_engine import __main__ as commands
from trade_engine import backups
from trade_engine.backups import (
    BACKUP_DIR,
    TABLES,
    BackupError,
    backup_files,
    kept_stores,
    make_backup,
    read_contents,
    remove_old,
    restore_backup,
)
from trade_engine.costs import GapSize, Side
from trade_engine.database import HOSTED_URL, connect, open_databases
from trade_engine.final_check import Part
from trade_engine.instruments import Option, OptionType, Share
from trade_engine.originals import Original, open_news_store
from trade_engine.pools import load_minutes, load_pools
from trade_engine.result_store import list_tests, load_test, save_test
from trade_engine.results import About, Note, NoteKind, Run, RunDay, Trade
from trade_engine.settings import PRIVATE_DIR, REPOSITORY
from trade_engine.simulator import Settled

type Pair = tuple[psycopg.Connection, psycopg.Connection]

NOW = datetime(2028, 1, 3, 15, 0, tzinfo=UTC)

# Everything but the row numbers, which can change.
EVERYTHING = {
    "prices": "SELECT name, (to_jsonb(price) - 'instrument_id')::text FROM engine.price"
    " JOIN engine.instrument ON id = instrument_id ORDER BY name, starts_at",
    "downloads": "SELECT name, (to_jsonb(d) - 'instrument_id' - 'id')::text FROM engine.download d"
    " JOIN engine.instrument i ON i.id = instrument_id ORDER BY d.id",
    "results": "SELECT to_jsonb(run) - 'instrument_id' FROM engine.run ORDER BY id",
    "news": "SELECT to_jsonb(n)::text FROM engine.news_item n ORDER BY source, id",
    "trades": "SELECT name, (to_jsonb(t) - 'instrument_id' - 'id')::text FROM engine.run_trade t"
    " JOIN engine.instrument i ON i.id = instrument_id ORDER BY t.id",
} | {
    table: f"SELECT to_jsonb(t) - 'id' - 'instrument_id' FROM engine.{table} t ORDER BY id"  # noqa: S608
    for table in ("run_settlement", "run_day", "run_note")
}


def everything(connection: psycopg.Connection) -> dict[str, list[tuple[object, ...]]]:
    return {what: connection.execute(query).fetchall() for what, query in EVERYTHING.items()}


def files(folder: Path) -> dict[str, bytes]:
    return {
        path.relative_to(folder).as_posix(): path.read_bytes()
        for path in folder.rglob("*")
        if path.is_file()
    }


def add_result(connection: psycopg.Connection, rule: str) -> None:
    """A saved test with a narrow and a wide run, and a failed download with awkward text."""
    share, day = Share("SPY"), OPENS.date()
    option = Option(share, day, Decimal(100), OptionType.CALL)
    note = 'tab\t line\n slash\\ "quote" é'
    trades = tuple(
        Trade(
            instrument=option,
            side=side,
            quantity=Decimal(1),
            decided_at=OPENS + n * MINUTE,
            minute=OPENS + n * MINUTE,
            last_trade=Decimal("1.10"),
            price=Decimal("1.10"),
            fee=Decimal(0),
        )
        for n, side in enumerate((Side.BUY, Side.SELL, Side.BUY), 1)
    )
    runs = [
        Run(
            about=About(
                rule=rule,
                rule_version="1",
                simulator="simple",
                simulator_version="1",
                source="sample",
                instrument=share,
                gap=gap,
                part=Part.PRACTICE,
                final=(day, day),
                first=OPENS,
                last=OPENS + 4 * MINUTE,
                settings={"account": {"starting_cash": "100"}, "note": note},
                fingerprint="SYNTHETIC",
            ),
            trades=trades,
            settled=(Settled(option, Decimal(1), OPENS + 4 * MINUTE, Decimal(101), Decimal(1)),),
            days=(RunDay(day, Decimal(90), Decimal(10), stopped=False),),
            notes=(Note(NoteKind.CHECK, option, OPENS, note),),
            last_price=None,
        )
        for gap in (GapSize.NARROW, GapSize.WIDE)
    ]
    save_test(connection, runs)
    connection.execute(
        "INSERT INTO engine.download (source, instrument_id, seconds, covers_from, covers_to,"
        " status, finished_at, problem) SELECT 'sample', id, 60, '2026-01-05Z', '2026-01-06Z',"
        " 'failed', now(), %s FROM engine.instrument",
        ("tab\t line\n\\N and \\. too",),
    )


def add_price(connection: psycopg.Connection, name: str) -> None:
    connection.execute("INSERT INTO engine.instrument (name) VALUES (%s)", (name,))
    connection.execute(
        "INSERT INTO engine.price (instrument_id, seconds, starts_at, source, kind, known_at,"
        " open, high, low, close) SELECT id, 60, '2026-01-05T15:00Z', 'sample', 'trade',"
        " '2026-01-05T15:01Z', 1, 1, 1, 1 FROM engine.instrument WHERE name = %s",
        (name,),
    )


def add_news(connection: psycopg.Connection, *ids: str, title: str = "SYNTHETIC") -> None:
    for id_ in ids:
        connection.execute(
            "INSERT INTO engine.news_item (source, id, feed, kind, title, summary, link,"
            " published_at, seen_at) VALUES ('agency', %s, 'feed', 'rates', %s, %s,"
            " 'https://example.com', '2026-01-05Z', '2026-01-05Z')",
            (id_, title, "tab\t line\n slash\\"),
        )
    open_news_store(os.environ).save(
        Original(source="agency", request="/feed", received_at=NOW, body=b"SYNTHETIC")
    )


def empty(*connections: psycopg.Connection) -> None:
    for connection in connections:
        connection.execute("TRUNCATE engine.instrument, engine.run, engine.news_item CASCADE")


@pytest.fixture
def folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The backup folder, with a space in its name like Google Drive's."""
    made = tmp_path / "My Drive" / "backups"
    made.mkdir(parents=True)
    monkeypatch.setenv(BACKUP_DIR, str(made))
    return made


@pytest.fixture
def private(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    made = tmp_path / "private"
    (made / "rules").mkdir(parents=True)
    (made / "account.toml").write_text("# SYNTHETIC")
    (made / "rules" / "café.py").write_bytes(b"# SYNTHETIC\r\n")
    monkeypatch.setenv(PRIVATE_DIR, str(made))
    return made


@pytest.fixture
def single(empty_database: str, alembic_config: Config) -> Iterator[psycopg.Connection]:
    """One local database for everything, with changes that are really saved."""
    command.upgrade(alembic_config, "head")
    with connect(os.environ) as connection:
        connection.autocommit = True
        yield connection
        empty(connection)


@pytest.fixture
def filled(single: psycopg.Connection) -> psycopg.Connection:
    fill()
    add_result(single, "first")
    add_news(single, "one")
    return single


@pytest.fixture
def pair(hosted_and_local: Pair) -> Iterator[Pair]:
    """Shares in one database and options in another, with results in the hosted one."""
    fill()
    add_result(hosted_and_local[0], "first")
    add_news(hosted_and_local[0], "one", "two")
    yield hosted_and_local
    empty(*hosted_and_local)


@pytest.fixture
def yes(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("builtins.input", lambda _: "yes")


def back_up(now: datetime = NOW, private: Path | None = None) -> Path:
    with open_databases(os.environ) as databases:
        folder = Path(os.environ[BACKUP_DIR])
        return make_backup(folder, databases, kept_stores(os.environ), private, now).path


def restore(path: Path, private: Path | None = None) -> backups.Restored:
    with open_databases(os.environ) as databases:
        return restore_backup(path, databases, kept_stores(os.environ), private)


@pytest.mark.usefixtures("folder", "yes")
def test_a_restore_into_an_empty_setup_gives_everything_back(
    pair: Pair,
    private: Path,
    data_folder: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    hosted, local = pair
    before = everything(hosted), everything(local)
    assert all(before[0].values())
    assert before[1]["prices"]
    originals = files(data_folder)
    assert originals
    assert commands.main(["backup"]) == 0
    empty(*pair)
    new_data, new_private = tmp_path / "new-data", tmp_path / "new" / "private"
    monkeypatch.setenv("DATA_DIR", str(new_data))
    monkeypatch.setenv(PRIVATE_DIR, str(new_private))
    assert commands.main(["restore"]) == 0
    assert (everything(hosted), everything(local)) == before
    assert files(new_data) == originals
    assert files(new_private) == files(private)
    assert "HOSTED" in capsys.readouterr().out
    # The restored originals still make the same prices, and new results don't clash.
    assert commands.main(["rebuild"]) == 0
    assert everything(hosted) == before[0]
    add_result(hosted, "second")
    assert len(everything(hosted)["results"]) == 4


@pytest.mark.usefixtures("folder")
def test_two_databases_can_be_restored_into_one(
    pair: Pair, monkeypatch: pytest.MonkeyPatch
) -> None:
    """How a backup is tried out without touching the hosted database."""
    hosted, local = pair
    add_price(local, "pair:ETH:USDT")
    shares, options = everything(hosted), everything(local)
    # Copies left from before shares moved to the hosted database, and a result from then.
    add_price(local, "share:US:SPY")
    add_result(local, "older")
    add_news(local, "two", "three", title="SYNTHETIC older copy")
    path = back_up()
    empty(*pair)
    monkeypatch.setenv(HOSTED_URL, "")
    restored = restore(path)
    assert restored.skipped == 1
    together = everything(local)
    assert together["prices"] == options["prices"] + shares["prices"]
    assert [row[0]["rule"] for row in together["results"]] == ["first"] * 2 + ["older"] * 2  # type: ignore[index]
    news = local.execute("SELECT id, title FROM engine.news_item ORDER BY seen_at, id").fetchall()
    assert news == [("one", "SYNTHETIC"), ("three", "SYNTHETIC older copy"), ("two", "SYNTHETIC")]
    trades = local.execute("SELECT rule FROM engine.run_trade JOIN engine.run ON run.id = run_id")
    assert sorted(rule for (rule,) in trades) == ["first"] * 6 + ["older"] * 6
    # The older test has new numbers, and its wide run still goes with its narrow one.
    newest, _, oldest, _ = list_tests(local)
    for saved, rule in ((newest, "older"), (oldest, "first")):
        pair_of_runs = load_test(local, saved.number)
        assert [each.about.gap for each, _ in pair_of_runs] == [GapSize.NARROW, GapSize.WIDE]
        assert {each.about.rule for each, _ in pair_of_runs} == {rule}


@pytest.mark.usefixtures("folder")
def test_one_database_can_be_restored_into_two(
    hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch
) -> None:
    hosted, local = hosted_and_local
    with monkeypatch.context() as alone:
        alone.setenv(HOSTED_URL, "")
        fill()
        add_price(local, "pair:ETH:USDT")
        add_result(local, "first")
        before = everything(local)
        path = back_up()
    empty(local)
    assert restore(path).skipped == 0
    shares, options = everything(hosted), everything(local)
    assert {str(row[0]).split(":")[0] for row in shares["prices"]} == {"share"}
    assert {str(row[0]).split(":")[0] for row in options["prices"]} == {"option", "pair"}
    assert len(shares["prices"]) + len(options["prices"]) == len(before["prices"])
    assert shares["results"] == before["results"]
    assert shares["trades"] == before["trades"]
    # Options are never put in a hosted database, even when there's nowhere else.
    empty(hosted, local)
    for name in ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"):
        monkeypatch.delenv(name)
    with pytest.raises(ValueError, match="kept in the local database"):
        restore(path)
    assert everything(hosted)["prices"] == []


@pytest.mark.usefixtures("folder")
def test_what_pools_charge_comes_back_beside_their_prices(
    pair: Pair, monkeypatch: pytest.MonkeyPatch
) -> None:
    hosted, local = pair
    pool, one, other = (f"0x{digit * 40}" for digit in "abc")
    add_price(local, f"pool:1:{pool}")
    local.execute(
        "INSERT INTO engine.pool (instrument_id, source, base, base_name, quote, quote_name,"
        " exchange, type, fee) SELECT id, 'sample', %s, 'ONE', %s, 'OTHER', 'SYNTHETIC', 'simple',"
        " 0.003 FROM engine.instrument WHERE name = %s",
        (f"token:1:{one}", f"token:1:{other}", f"pool:1:{pool}"),
    )
    local.execute(
        "INSERT INTO engine.pool_minute SELECT id, 'sample', '2028-01-03', 5, 500, 1.001"
        " FROM engine.instrument WHERE name = %s",
        (f"pool:1:{pool}",),
    )
    before = load_pools(local, 30)
    assert before[0].days
    held = load_minutes(local, before[0].details)
    assert held
    path = back_up()
    empty(*pair)
    restore(path)
    assert (load_pools(hosted, 30), load_pools(local, 30)) == ([], before)
    assert load_minutes(local, before[0].details) == held
    empty(*pair)
    monkeypatch.setenv(HOSTED_URL, "")
    restore(path)
    assert load_pools(local, 30) == before


@pytest.mark.usefixtures("folder")
def test_a_restore_never_writes_over_prices_or_results(filled: psycopg.Connection) -> None:
    path = back_up()
    before = everything(filled)
    with pytest.raises(BackupError, match="already has prices, results or news"):
        restore(path)
    filled.execute("DELETE FROM engine.price")
    filled.execute("DELETE FROM engine.download")
    filled.execute("DELETE FROM engine.news_item")
    with pytest.raises(BackupError, match="already has prices, results or news"):
        restore(path)
    assert everything(filled)["results"] == before["results"]


@pytest.mark.usefixtures("folder")
def test_a_changed_file_stops_the_restore_and_the_same_ones_dont(
    filled: psycopg.Connection, private: Path, data_folder: Path
) -> None:
    before = everything(filled)
    path = back_up(private=private)
    empty(filled)
    gone = private / "rules" / "café.py"
    gone.unlink()
    (private / "account.toml").write_text("# SYNTHETIC and changed since")
    with pytest.raises(BackupError, match=r"account\.toml"):
        restore(path, private)
    assert everything(filled)["prices"] == []
    assert not gone.exists()
    (private / "account.toml").write_text("# SYNTHETIC")
    originals = files(data_folder)
    assert restore(path, private).files == 1
    assert everything(filled) == before
    assert gone.read_bytes() == b"# SYNTHETIC\r\n"
    assert files(data_folder) == originals


@pytest.mark.usefixtures("folder")
def test_a_problem_with_a_file_leaves_the_tables_empty(
    filled: psycopg.Connection, data_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = back_up()
    empty(filled)
    shutil.rmtree(data_folder)

    def full(*_: object) -> None:
        raise OSError("SYNTHETIC: the disk is full")

    monkeypatch.setattr(backups, "_pour", full)
    with pytest.raises(OSError, match="full"):
        restore(path)
    assert everything(filled)["prices"] == []
    assert files(data_folder) == {}


@pytest.mark.usefixtures("folder")
def test_private_files_need_somewhere_to_go(filled: psycopg.Connection, private: Path) -> None:
    path = back_up(private=private)
    empty(filled)
    with pytest.raises(BackupError, match=PRIVATE_DIR):
        restore(path)


@pytest.mark.usefixtures("folder")
def test_a_damaged_backup_changes_nothing(filled: psycopg.Connection) -> None:
    path = back_up()
    empty(filled)
    whole = path.read_bytes()
    with zipfile.ZipFile(path) as archive:
        price = archive.getinfo("databases/0/price.tsv")
    place = price.header_offset + 200
    path.write_bytes(whole[:place] + bytes([whole[place] ^ 1]) + whole[place + 1 :])
    with pytest.raises(BackupError, match="damaged"):
        restore(path)
    path.write_bytes(whole[: len(whole) // 2])
    with pytest.raises(BackupError, match="damaged"):
        restore(path)
    assert everything(filled)["prices"] == []


@pytest.mark.parametrize(
    "name",
    ["private/../../out.txt", "private//out.txt", "private/a\\..\\out.txt", "private/C:out.txt",
     "originals/../00000001.zip", "originals/sample/run.exe"],
)  # fmt: skip
@pytest.mark.usefixtures("folder")
def test_a_file_that_would_land_elsewhere_is_refused(
    filled: psycopg.Connection, private: Path, name: str
) -> None:
    path = back_up()
    empty(filled)
    with zipfile.ZipFile(path, "a") as archive:
        archive.writestr(name, "SYNTHETIC")
    with pytest.raises(ValueError if ".." in name and "originals" in name else BackupError):
        restore(path, private)
    assert everything(filled)["prices"] == []


@pytest.mark.usefixtures("folder")
def test_a_backup_from_newer_tables_is_refused(filled: psycopg.Connection) -> None:
    filled.execute("ALTER TABLE engine.price ADD COLUMN later text")
    path = back_up()
    empty(filled)
    filled.execute("ALTER TABLE engine.price DROP COLUMN later")
    with pytest.raises(BackupError, match="newer version"):
        restore(path)


def test_every_table_is_backed_up(single: psycopg.Connection) -> None:
    """A new table has to be added to TABLES, or backups would leave it out."""
    rows = single.execute(
        "SELECT table_name FROM information_schema.tables"
        " WHERE table_schema = 'engine' AND table_name <> 'alembic_version'"
    )
    assert {name for (name,) in rows} == set(TABLES)


@pytest.mark.usefixtures("filled")
def test_the_last_seven_are_kept_and_other_files_left_alone(
    folder: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    other = folder / "holiday.zip"
    other.write_text("SYNTHETIC")
    first = datetime(2020, 1, 1, tzinfo=UTC)
    made = [back_up(first + timedelta(days=day)) for day in range(9)]
    assert remove_old(folder) == made[:2]
    assert commands.main(["backup"]) == 0
    kept = backup_files(folder)
    assert kept[:-1] == made[3:]
    assert len(kept) == 7
    assert other.exists()
    assert "to keep the last 7" in capsys.readouterr().out


def test_fewer_prices_than_last_time_is_pointed_out(
    filled: psycopg.Connection, folder: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    back_up(datetime(2020, 1, 1, tzinfo=UTC))
    assert commands.main(["backup"]) == 0
    assert "Warning" not in capsys.readouterr().out
    for path in backup_files(folder)[1:]:
        path.unlink()
    filled.execute("DELETE FROM engine.price WHERE starts_at > '2026-01-06Z'")
    assert commands.main(["backup"]) == 0
    assert "fewer prices" in capsys.readouterr().out


@pytest.mark.usefixtures("filled")
def test_a_failed_backup_leaves_nothing_behind(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    left = folder / "trade-backup-20270101-000000.partial"
    left.write_text("SYNTHETIC: cut off earlier")

    def broken(_: Path) -> None:
        raise BackupError("SYNTHETIC")

    monkeypatch.setattr(backups, "_check", broken)
    with pytest.raises(BackupError):
        back_up()
    assert files(folder) == {}


@pytest.mark.usefixtures("single")
def test_an_empty_setup_isnt_backed_up(folder: Path) -> None:
    with pytest.raises(BackupError, match="nothing to back up"):
        back_up()
    assert files(folder) == {}


@pytest.mark.usefixtures("filled")
def test_sign_ins_and_passwords_never_go_in(
    folder: Path, data_folder: Path, private: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (data_folder / "sign-ins").mkdir()
    (data_folder / "sign-ins" / "any.json").write_text("SYNTHETIC-token")
    with zipfile.ZipFile(back_up(private=private)) as archive:
        held = {name: archive.read(name) for name in archive.namelist()}
    assert not [name for name in held if "sign-ins" in name]
    secrets = [b"SYNTHETIC-token", os.environ["POSTGRES_PASSWORD"].encode()]
    assert not [name for name, body in held.items() if any(secret in body for secret in secrets)]
    # Even if the data folder is put inside the private one.
    monkeypatch.setenv(PRIVATE_DIR, str(data_folder.parent))
    monkeypatch.setenv(BACKUP_DIR, str(REPOSITORY.parent))
    before = files(folder)
    assert commands.main(["backup"]) == 1
    assert files(folder) == before


@pytest.mark.usefixtures("single")
@pytest.mark.parametrize("where", ["", "repository", "missing", "originals", "private"])
def test_a_wrong_backup_folder_is_refused(
    where: str,
    data_folder: Path,
    private: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    places = {
        "": "",
        "repository": str(REPOSITORY / "backups"),
        "missing": str(tmp_path / "unplugged"),
        "originals": str(data_folder / "originals" / "backups"),
        "private": str(private / "rules"),
    }
    monkeypatch.setenv(BACKUP_DIR, places[where])
    assert commands.main(["backup"]) == 1
    shown = capsys.readouterr().err
    assert ("isn't there" if where == "missing" else BACKUP_DIR) in shown


@pytest.mark.usefixtures("filled", "folder")
def test_a_missing_private_folder_stops_the_backup(tmp_path: Path) -> None:
    with pytest.raises(BackupError, match="private folder"):
        back_up(private=tmp_path / "unplugged")


@pytest.mark.usefixtures("filled")
def test_deleting_a_source_lists_the_backups_that_hold_it(
    folder: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    path = back_up()
    assert read_contents(path).sources == ("agency", "sample")
    damaged = folder / "trade-backup-20270101-000000.zip"
    damaged.write_text("SYNTHETIC")
    monkeypatch.setattr("builtins.input", lambda _: "sample")
    assert commands.main(["delete-source", "sample"]) == 0
    shown = capsys.readouterr().out
    assert "still hold data from sample" in shown
    assert str(path) in shown
    assert "can't be read" in shown
    assert str(damaged) in shown
    assert path.exists()
    # Asking again still lists them, though nothing is left here.
    assert commands.main(["delete-source", "sample"]) == 1
    assert str(path) in capsys.readouterr().out
    monkeypatch.setenv(BACKUP_DIR, "")
    assert commands.main(["delete-source", "sample"]) == 1
    assert "Backups weren't checked" in capsys.readouterr().out


@pytest.mark.usefixtures("filled", "folder")
def test_restoring_needs_a_yes(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    assert commands.main(["restore"]) == 1
    assert "no backups" in capsys.readouterr().err
    path = back_up()
    monkeypatch.setattr("builtins.input", lambda _: "no")
    assert commands.main(["restore", path.name]) == 1
    assert "Nothing was restored" in capsys.readouterr().out
    assert commands.main(["restore", "trade-backup-other.zip"]) == 1
    assert "There's no backup at" in capsys.readouterr().err
