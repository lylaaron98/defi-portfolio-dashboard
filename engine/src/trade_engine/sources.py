"""What the engine does with everything from one source: keep it, rebuild it or delete it."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import psycopg

from trade_engine.originals import Original, OriginalStore, Size
from trade_engine.price_source import Reader
from trade_engine.price_store import Saved, save_prices
from trade_engine.prices import Price, PriceError, check_source


class RebuildError(Exception):
    """The rebuild stopped, and no price was changed."""


@dataclass(frozen=True, slots=True)
class Refused:
    """An original whose prices weren't usable, so none of them were saved."""

    path: Path
    reason: str


@dataclass(frozen=True, slots=True)
class Rebuilt:
    source: str
    originals: int
    before: int
    after: int
    refused: tuple[Refused, ...]


@dataclass(frozen=True, slots=True)
class Holdings:
    """Everything stored from one source."""

    originals: Size
    prices: int
    first: datetime | None
    last: datetime | None
    downloads: int

    @property
    def empty(self) -> bool:
        return not (self.originals.files or self.prices or self.downloads)


def keep_and_save(
    connection: psycopg.Connection, store: OriginalStore, reader: Reader, original: Original
) -> Saved:
    """Store a response before reading it, then save its prices.

    Every download goes through here, so that a rebuild repeats exactly what it did.
    """
    store.save(original)
    return save_prices(connection, _read_prices(reader, original))


def rebuild(
    connection: psycopg.Connection,
    store: OriginalStore,
    readers: Mapping[str, Reader],
    accept_fewer: Callable[[Sequence[Rebuilt]], bool],
) -> list[Rebuilt]:
    """Replace the prices of every source that has originals, or change nothing at all.

    If any source would end up with fewer prices than it has now, `accept_fewer` decides.
    """
    with connection.transaction():
        # Nothing else can change prices until this ends, though they can still be read.
        connection.execute("LOCK TABLE engine.price IN SHARE ROW EXCLUSIVE MODE")
        sources = store.sources()
        if unknown := [source for source in sources if source not in readers]:
            raise RebuildError(f"The engine can't read originals from {', '.join(unknown)}.")
        results = [_rebuild_one(connection, store, readers[name], name) for name in sources]
        if any(result.after < result.before for result in results) and not accept_fewer(results):
            raise RebuildError("Cancelled.")
    return results


def sources_with_prices(connection: psycopg.Connection) -> list[str]:
    rows = connection.execute("SELECT DISTINCT source FROM engine.price ORDER BY 1").fetchall()
    return [name for (name,) in rows]


def holdings(connection: psycopg.Connection, store: OriginalStore, source: str) -> Holdings:
    check_source(source)
    row = connection.execute(
        "SELECT count(*), min(starts_at), max(starts_at),"
        " (SELECT count(*) FROM engine.download WHERE source = %(source)s)"
        " FROM engine.price WHERE source = %(source)s",
        {"source": source},
    ).fetchone()
    assert row is not None  # noqa: S101
    prices, first, last, downloads = row
    return Holdings(store.size(source), prices, first, last, downloads)


def delete_source(connection: psycopg.Connection, store: OriginalStore, source: str) -> None:
    """Delete a source's prices, download history and originals. It can safely be run again.

    The connection must be in autocommit mode, so that the originals, which could bring the
    rest back, only go once the database has finished.
    """
    if not connection.autocommit:
        raise ValueError("delete_source needs a connection in autocommit mode.")
    check_source(source)
    with connection.transaction():
        connection.execute("DELETE FROM engine.price WHERE source = %s", (source,))
        # Without this, a later download would think it already had these prices.
        connection.execute("DELETE FROM engine.download WHERE source = %s", (source,))
    store.delete(source)


def _read_prices(reader: Reader, original: Original) -> list[Price]:
    prices = list(reader(original))
    if any(price.source != original.source for price in prices):
        raise PriceError(f"A response from {original.source} gave another source's prices.")
    return prices


def _rebuild_one(
    connection: psycopg.Connection, store: OriginalStore, reader: Reader, source: str
) -> Rebuilt:
    before = connection.execute("DELETE FROM engine.price WHERE source = %s", (source,)).rowcount
    originals = 0
    refused = []
    for path, original in store.load(source):
        originals += 1
        try:
            save_prices(connection, _read_prices(reader, original))
        except PriceError as error:
            # It was refused when it was downloaded too, so it never added any prices.
            refused.append(Refused(path, str(error)))
    row = connection.execute(
        "SELECT count(*) FROM engine.price WHERE source = %s", (source,)
    ).fetchone()
    assert row is not None  # noqa: S101
    return Rebuilt(source, originals, before, int(row[0]), tuple(refused))
