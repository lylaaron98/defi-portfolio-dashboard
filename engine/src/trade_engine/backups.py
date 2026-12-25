"""Backs up everything that can't be downloaded again, and puts it back.

A backup is one zip file holding every engine table from each database in use, the original
downloads and the private folder. Its `about.json` says what's inside. Keys, passwords and sign-ins
are never included, and neither are the web app's accounts.

Restoring only ever adds. It needs empty tables, and stops if a file here differs from the backup's.
"""

import io
import json
import os
import re
import zipfile
import zlib
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import ExitStack
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from pathlib import Path, PurePosixPath
from typing import IO, Any

import psycopg
from psycopg import sql

from trade_engine.database import ALWAYS_LOCAL, SCHEMA, Databases
from trade_engine.instruments import parse_id
from trade_engine.originals import OriginalStore, open_news_store, open_store
from trade_engine.prices import check_source
from trade_engine.settings import PRIVATE_DIR, SettingsError, folder_setting, outside_repository
from trade_engine.sources import together

BACKUP_DIR = "BACKUP_DIR"
KEPT = 7

# Every engine table, with the ones others point to first. A test fails if one is missing.
# What belongs to a result, after the result itself.
_RUN_PARTS = ("run_trade", "run_settlement", "run_day", "run_note")
TABLES = (
    "instrument",
    "pool",
    "pool_minute",
    "price",
    "download",
    "run",
    *_RUN_PARTS,
    "news_item",
)
# Nothing points to these rows, so they get new numbers when they're restored, in the same order.
_RENUMBERED = ("download", *_RUN_PARTS)
# The columns that hold a result's number, which changes if it's restored after others.
_RUN_NUMBERS = {"run": ("id", "first_run_id")} | dict.fromkeys(_RUN_PARTS, ("run_id",))

_FORMAT = 1
_NAME = re.compile(r"trade-backup-\d{8}-\d{6}\.zip")
_ORIGINAL = re.compile(r"([^/]+)/\d+\.zip")
_CHUNK = 1024 * 1024
_NOTHING = rb"\N"  # How an empty value is written.


class BackupError(Exception):
    """A backup can't be made, read or restored."""


@dataclass(frozen=True, slots=True)
class Table:
    columns: tuple[str, ...]
    rows: int


@dataclass(frozen=True, slots=True)
class Part:
    """What came from one database."""

    place: str
    tables: Mapping[str, Table]


@dataclass(frozen=True, slots=True)
class Contents:
    made_at: datetime
    sources: tuple[str, ...]
    """Every price and news source with anything in this backup."""
    databases: tuple[Part, ...]
    originals: int
    private_files: int | None
    """None when there was no private folder."""

    @property
    def prices(self) -> int:
        return self.rows("price")

    def rows(self, table: str) -> int:
        return sum(part.tables[table].rows for part in self.databases if table in part.tables)


@dataclass(frozen=True, slots=True)
class Backup:
    path: Path
    contents: Contents


@dataclass(frozen=True, slots=True)
class Restored:
    prices: int
    skipped: int
    """Prices left out because they were in a database that wasn't being used for them."""
    files: int
    """Files added. Ones that were already here and the same aren't counted."""


def kept_stores(env: Mapping[str, str]) -> dict[str, OriginalStore]:
    """Every kind of original download, under the name of its folder in a backup."""
    return {"originals": open_store(env), "news-originals": open_news_store(env)}


def backup_folder(env: Mapping[str, str], private: Path | None) -> Path:
    """The folder `BACKUP_DIR` names. It has to exist, because a missing one may be an unplugged
    drive or a cloud folder that isn't running."""
    folder = folder_setting(env, BACKUP_DIR)
    if folder is None:
        raise SettingsError(f"Set {BACKUP_DIR} in .env to the folder for backups.")
    outside_repository(folder, BACKUP_DIR)
    backed_up = [store.root for store in kept_stores(env).values()]
    if any(folder.is_relative_to(held) for held in (*backed_up, private) if held):
        raise SettingsError(f"{BACKUP_DIR} in .env is inside a folder that gets backed up.")
    if not folder.is_dir():
        raise BackupError(
            f"The backup folder {folder} isn't there. Plug in its drive, start the app that syncs"
            " it, or make the folder."
        )
    return folder


def make_backup(
    folder: Path,
    databases: Databases,
    stores: Mapping[str, OriginalStore],
    private: Path | None,
    now: datetime,
) -> Backup:
    """Write a new backup and check it reads back. Older ones aren't touched."""
    if private is not None:
        if not private.is_dir():
            raise BackupError(
                f"The private folder {private} isn't there, so nothing was backed up."
            )
        if any(store.root.parent.is_relative_to(private) for store in stores.values()):
            # The data folder also holds sign-ins, which never go in a backup.
            raise SettingsError(f"The data folder is inside the one {PRIVATE_DIR} names.")
    final = folder / f"trade-backup-{now.astimezone(UTC):%Y%m%d-%H%M%S}.zip"
    if final.exists():
        raise BackupError(f"{final.name} was made this second. Try again.")
    partial = final.with_suffix(".partial")
    for unfinished in folder.glob("trade-backup-*.partial"):
        unfinished.unlink()  # Left by a backup that was cut off.
    try:
        # It only gets its real name once it's complete, so half a backup never looks like one.
        with partial.open("xb") as file:
            with zipfile.ZipFile(file, "w", zipfile.ZIP_DEFLATED, strict_timestamps=False) as new:
                contents = _write(new, databases, stores, private, now)
            file.flush()
            os.fsync(file.fileno())
        stored = any(contents.rows(table) for table in ("price", "run", "news_item"))
        if not (stored or contents.originals or contents.private_files):
            raise BackupError("There's nothing to back up yet.")
        _check(partial)
        partial.rename(final)
    finally:
        partial.unlink(missing_ok=True)
    return Backup(final, contents)


def backup_files(folder: Path) -> list[Path]:
    """Every backup, oldest first."""
    return sorted(path for path in folder.iterdir() if _NAME.fullmatch(path.name))


def remove_old(folder: Path, keep: int = KEPT) -> list[Path]:
    """Delete all but the newest few. Any other file in the folder is left alone."""
    old = backup_files(folder)[:-keep]
    for path in old:
        path.unlink()
    return old


def read_contents(path: Path) -> Contents:
    try:
        with zipfile.ZipFile(path) as archive:
            return _contents(json.loads(archive.read("about.json")))
    except FileNotFoundError:
        raise BackupError(f"There's no backup at {path}.") from None
    except (zipfile.BadZipFile, zlib.error, KeyError, ValueError, TypeError, EOFError) as error:
        raise BackupError(f"{path} is damaged, or isn't a backup.") from error


def backups_with(folder: Path, source: str) -> tuple[list[Path], list[Path]]:
    """The backups that hold anything from a source, then the ones that can't be read to tell."""
    holding, unreadable = [], []
    for path in backup_files(folder):
        try:
            if source in read_contents(path).sources:
                holding.append(path)
        except (BackupError, OSError):
            unreadable.append(path)
    return holding, unreadable


def restore_backup(
    path: Path, databases: Databases, stores: Mapping[str, OriginalStore], private: Path | None
) -> Restored:
    """Put a backup back, or change nothing in the databases if any of it can't be."""
    contents = read_contents(path)
    # This also fetches the whole file first, if a cloud folder only keeps it online.
    _check(path)
    with zipfile.ZipFile(path) as archive, together(databases):
        for place, connection in databases.each:
            # A hosted database would otherwise hang up while it waits for the local one.
            connection.execute("SET LOCAL idle_in_transaction_session_timeout = 0")
            connection.execute("SET LOCAL client_encoding = 'UTF8'")
            _require_empty(place, connection)
        files = _missing_files(archive, stores, private)
        prices, skipped = _load(archive, contents, databases)
        # Last, so that a problem with the tables leaves the folders as they were.
        for name, target in files:
            _extract(archive, name, target)
    return Restored(prices, skipped, len(files))


def _write(
    archive: zipfile.ZipFile,
    databases: Databases,
    stores: Mapping[str, OriginalStore],
    private: Path | None,
    now: datetime,
) -> Contents:
    sources: set[str] = set()
    parts = []
    for number, (place, connection) in enumerate(databases.each):
        with connection.transaction():
            # Every table as it was at one moment, even if a download is running.
            connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            connection.execute("SET LOCAL client_encoding = 'UTF8'")
            tables = {table: _dump(archive, connection, number, table) for table in TABLES}
            found = connection.execute(
                "SELECT source FROM engine.price UNION SELECT source FROM engine.download"
                " UNION SELECT source FROM engine.news_item"
            )
            sources.update(name for (name,) in found)
        parts.append(Part(place, tables))
    # The originals come after the prices made from them, so none of those can be missing.
    originals = 0
    for kind, store in stores.items():
        for source in store.sources():
            sources.add(source)
            for path in sorted(store.folder(source).glob("*.zip")):
                # They're already compressed.
                archive.write(path, f"{kind}/{source}/{path.name}", zipfile.ZIP_STORED)
                originals += 1
    private_files = None
    if private is not None:
        found_files = sorted(path for path in private.rglob("*") if path.is_file())
        for path in found_files:
            archive.write(path, f"private/{path.relative_to(private).as_posix()}")
        private_files = len(found_files)
    contents = Contents(now, tuple(sorted(sources)), tuple(parts), originals, private_files)
    archive.writestr("about.json", json.dumps(_about(contents), indent=2))
    return contents


def _dump(
    archive: zipfile.ZipFile, connection: psycopg.Connection, number: int, table: str
) -> Table:
    columns = _columns(connection, table)
    if table in _RENUMBERED:
        columns.remove("id")
    query = sql.SQL("COPY (SELECT {} FROM {} {}) TO STDOUT").format(
        sql.SQL(", ").join(map(sql.Identifier, columns)),
        sql.Identifier(SCHEMA, table),
        sql.SQL("" if table in ("pool", "pool_minute", "price") else "ORDER BY id"),
    )
    rows = 0
    with (
        archive.open(_entry(number, table), "w", force_zip64=True) as entry,
        io.BufferedWriter(entry, _CHUNK) as file,
        connection.cursor().copy(query) as copy,
    ):
        for block in copy:
            rows += bytes(block).count(b"\n")
            file.write(block)
    return Table(tuple(columns), rows)


def _columns(connection: psycopg.Connection, table: str) -> list[str]:
    rows = connection.execute(
        "SELECT column_name FROM information_schema.columns"
        " WHERE table_schema = %s AND table_name = %s ORDER BY ordinal_position",
        (SCHEMA, table),
    ).fetchall()
    return [name for (name,) in rows]


def _entry(number: int, table: str) -> str:
    return f"databases/{number}/{table}.tsv"


def _about(contents: Contents) -> dict[str, Any]:
    return {
        "format": _FORMAT,
        "made_at": contents.made_at.astimezone(UTC).isoformat(),
        "sources": contents.sources,
        "databases": [
            {
                "place": part.place,
                "tables": {
                    name: {"columns": table.columns, "rows": table.rows}
                    for name, table in part.tables.items()
                },
            }
            for part in contents.databases
        ],
        "originals": contents.originals,
        "private_files": contents.private_files,
    }


def _contents(about: Mapping[str, Any]) -> Contents:
    if about["format"] != _FORMAT:
        raise BackupError("This backup was made by a newer version. Update the code first.")
    return Contents(
        made_at=datetime.fromisoformat(about["made_at"]),
        sources=tuple(about["sources"]),
        databases=tuple(
            Part(
                part["place"],
                {
                    name: Table(tuple(table["columns"]), table["rows"])
                    for name, table in part["tables"].items()
                },
            )
            for part in about["databases"]
        ),
        originals=about["originals"],
        private_files=about["private_files"],
    )


def _check(path: Path) -> None:
    """Read every file in a backup and compare it with its checksum."""
    try:
        with zipfile.ZipFile(path) as archive:
            damaged = archive.testzip()
    except (zipfile.BadZipFile, zlib.error, EOFError) as error:
        raise BackupError(f"{path} is damaged. Nothing was changed.") from error
    if damaged:
        raise BackupError(f"{path} is damaged at {damaged}. Nothing was changed.")


def _require_empty(place: str, connection: psycopg.Connection) -> None:
    connection.execute(
        "LOCK TABLE engine.pool, engine.pool_minute, engine.price, engine.download, engine.run,"
        " engine.news_item IN SHARE ROW EXCLUSIVE MODE"
    )
    row = connection.execute(
        "SELECT EXISTS (SELECT FROM engine.price) OR EXISTS (SELECT FROM engine.download)"
        " OR EXISTS (SELECT FROM engine.pool) OR EXISTS (SELECT FROM engine.pool_minute)"
        " OR EXISTS (SELECT FROM engine.run) OR EXISTS (SELECT FROM engine.news_item)"
    ).fetchone()
    if row != (False,):
        raise BackupError(
            f"The {place} database already has prices, results or news. A restore never"
            " writes over them, so it needs an empty database. See docs/backups.md."
        )


def _load(archive: zipfile.ZipFile, contents: Contents, databases: Databases) -> tuple[int, int]:
    """Fill the tables, and say how many prices went in and how many were left out."""
    each = [connection for _, connection in databases.each]
    parts = contents.databases
    same = len(parts) == len(each) == 2
    before = skipped = 0
    for number, part in enumerate(parts):
        _require_known_columns(part, each[0])
        # Results stay with the database they came from, or go in the main one.
        home = each[number] if same else databases.main
        names = {key: name.decode() for key, name in _rows(archive, number, "instrument")}
        ids = {
            connection: _add_instruments(connection, names)
            for connection in ([home] if same else each)
        }
        stays = _always(home)
        goes_to = stays if same else _holder(databases, names, second=number == 1, of=len(parts))

        for table in ("pool", "pool_minute"):
            if table in part.tables:  # Backups from before there were pools don't have them.
                _copy_in(archive, number, part, table, ids, goes_to)
        skipped += _copy_in(archive, number, part, "price", ids, goes_to)
        _copy_in(archive, number, part, "download", ids, goes_to)
        # A second database's results follow on from the first's.
        offset = _last_run(home)
        _copy_in(archive, number, part, "run", ids, stays, offset)
        for table in _RUN_PARTS:
            if table in part.tables:  # Older backups only have the trades.
                _copy_in(archive, number, part, table, ids, stays, offset)
        home.execute(
            "SELECT setval(pg_get_serial_sequence('engine.run', 'id'), max(id))"
            " FROM engine.run HAVING count(*) > 0"
        )
        if "news_item" in part.tables:  # Backups from before there was news don't have it.
            _add_news(archive, number, part, home)
        before += part.tables["price"].rows
    after = 0
    for connection in each:
        row = connection.execute("SELECT count(*) FROM engine.price").fetchone()
        assert row is not None  # noqa: S101
        after += row[0]
    if after != before - skipped:
        raise BackupError(
            f"Only {after:,} of {before - skipped:,} prices went in. Nothing was kept."
        )
    return after, skipped


type _Chooser = Callable[[bytes], psycopg.Connection | None]


def _always(connection: psycopg.Connection) -> _Chooser:
    return lambda _: connection


def _holder(databases: Databases, names: Mapping[bytes, str], *, second: bool, of: int) -> _Chooser:
    """Picks the database that should hold an instrument now, or None to leave it out."""

    @cache
    def choose(key: bytes) -> psycopg.Connection | None:
        instrument = parse_id(names[key])
        # Two databases are becoming one. Each was only in use for its own kind of price, so any
        # others in it are old copies.
        if of > 1 and (type(instrument) in ALWAYS_LOCAL) != second:
            return None
        return databases.holding(instrument)

    return choose


def _require_known_columns(part: Part, connection: psycopg.Connection) -> None:
    for name, table in part.tables.items():
        known = _columns(connection, name) if name in TABLES else []
        if not set(table.columns) <= set(known):
            raise BackupError(
                "This backup was made by a newer version. Update the code and run `make migrate`."
            )


def _rows(archive: zipfile.ZipFile, number: int, table: str) -> Iterator[list[bytes]]:
    """A tab or a line end inside a value is written as an escape, so splitting is safe."""
    with archive.open(_entry(number, table)) as entry, io.BufferedReader(entry, _CHUNK) as file:  # type: ignore[type-var]
        for line in file:
            yield line.rstrip(b"\n").split(b"\t")


def _add_instruments(
    connection: psycopg.Connection, names: Mapping[bytes, str]
) -> dict[bytes, bytes]:
    """Each instrument's number in the backup, and the number it has here."""
    wanted = list(names.values())
    connection.execute(
        "INSERT INTO engine.instrument (name) SELECT unnest(%s::text[])"
        " ON CONFLICT (name) DO NOTHING",
        (wanted,),
    )
    rows = connection.execute(
        "SELECT name, id FROM engine.instrument WHERE name = ANY(%s)", (wanted,)
    )
    here = {name: str(number).encode() for name, number in rows}
    return {key: here[name] for key, name in names.items()}


def _last_run(connection: psycopg.Connection) -> int:
    row = connection.execute("SELECT coalesce(max(id), 0) FROM engine.run").fetchone()
    assert row is not None  # noqa: S101
    return int(row[0])


def _copy_in(
    archive: zipfile.ZipFile,
    number: int,
    part: Part,
    table: str,
    ids: Mapping[psycopg.Connection, Mapping[bytes, bytes]],
    goes_to: _Chooser,
    run_offset: int = 0,
) -> int:
    """Copy one table's rows to wherever each belongs, and count the ones left out."""
    columns: Sequence[str] = part.tables[table].columns
    instrument = columns.index("instrument_id") if "instrument_id" in columns else None
    run_columns = [columns.index(name) for name in _RUN_NUMBERS.get(table, ()) if name in columns]
    query = sql.SQL("COPY {} ({}) FROM STDIN").format(
        sql.Identifier(SCHEMA, table), sql.SQL(", ").join(map(sql.Identifier, columns))
    )
    skipped = 0
    with ExitStack() as stack:
        copies = {
            connection: stack.enter_context(connection.cursor().copy(query)) for connection in ids
        }
        for row in _rows(archive, number, table):
            key = b"" if instrument is None else row[instrument]
            connection = goes_to(key)
            if connection is None:
                skipped += 1
                continue
            if instrument is not None:
                row[instrument] = ids[connection][key]
            for column in run_columns:
                if row[column] != _NOTHING:
                    row[column] = str(int(row[column]) + run_offset).encode()
            copies[connection].write(b"\t".join(row) + b"\n")
    return skipped


def _add_news(
    archive: zipfile.ZipFile, number: int, part: Part, connection: psycopg.Connection
) -> None:
    """Add news, leaving out any that the main database's part already brought."""
    columns = sql.SQL(", ").join(map(sql.Identifier, part.tables["news_item"].columns))
    connection.execute("CREATE TEMP TABLE arriving (LIKE engine.news_item) ON COMMIT DROP")
    with connection.cursor().copy(sql.SQL("COPY arriving ({}) FROM STDIN").format(columns)) as copy:
        for row in _rows(archive, number, "news_item"):
            copy.write(b"\t".join(row) + b"\n")
    connection.execute(
        sql.SQL(
            "INSERT INTO engine.news_item ({0}) SELECT {0} FROM arriving ON CONFLICT DO NOTHING"
        ).format(columns)
    )
    connection.execute("DROP TABLE arriving")


def _missing_files(
    archive: zipfile.ZipFile, stores: Mapping[str, OriginalStore], private: Path | None
) -> list[tuple[str, Path]]:
    """The backup's files that aren't here yet. One that's here and different stops the restore."""
    missing, different = [], []
    for info in archive.infolist():
        kind, _, rest = info.filename.partition("/")
        if kind in stores:
            if not (match := _ORIGINAL.fullmatch(rest)):
                raise BackupError(f"The backup has a file with an unsafe name, {info.filename!r}.")
            check_source(match[1])
            target = stores[kind].root / rest
        elif kind == "private":
            if private is None:
                raise BackupError(
                    f"This backup holds private files. Set {PRIVATE_DIR} in .env to say where"
                    " they go."
                )
            target = _inside(private, rest)
        else:
            continue
        if not target.exists():
            missing.append((info.filename, target))
        elif not _is_same(target, info):
            different.append(target)
    if different:
        raise BackupError(
            f"{len(different):,} files here aren't the same as in the backup, starting with"
            f" {different[0]}. A restore never writes over a file. Move that folder somewhere"
            " else, then run it again."
        )
    return missing


def _inside(folder: Path, name: str) -> Path:
    parts = PurePosixPath(name).parts
    # Windows also reads a backslash as a folder and a colon as a drive.
    if not parts or parts[0] == "/" or ".." in parts or "\\" in name or ":" in name:
        raise BackupError(f"The backup has a file with an unsafe name, {name!r}.")
    return folder.joinpath(*parts)


def _is_same(path: Path, info: zipfile.ZipInfo) -> bool:
    if not path.is_file() or path.stat().st_size != info.file_size:
        return False
    checksum = 0
    with path.open("rb") as file:
        while block := file.read(_CHUNK):
            checksum = zlib.crc32(block, checksum)
    return checksum == info.CRC


def _extract(archive: zipfile.ZipFile, name: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(f"{target.name}.partial")
    try:
        with archive.open(name) as source, partial.open("wb") as file:
            _pour(source, file)
        partial.rename(target)
    finally:
        partial.unlink(missing_ok=True)


def _pour(source: IO[bytes], file: IO[bytes]) -> None:
    while block := source.read(_CHUNK):
        file.write(block)
    file.flush()
    os.fsync(file.fileno())
