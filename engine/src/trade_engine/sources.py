"""What the engine does with everything from one source: keep it, rebuild it or delete it."""

from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from types import MappingProxyType

import psycopg

from trade_engine.database import Databases
from trade_engine.instruments import Option, Share
from trade_engine.originals import Original, OriginalStore, Size
from trade_engine.pools import PoolMinute, save_minutes
from trade_engine.price_source import PoolReader, PriceSource, Reader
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
class Holding:
    """What one database stores from one source."""

    place: str
    prices: int
    first: datetime | None
    last: datetime | None
    downloads: int


@dataclass(frozen=True, slots=True)
class Holdings:
    """Everything stored from one source."""

    originals: Size
    databases: tuple[Holding, ...]

    @property
    def empty(self) -> bool:
        return not (
            self.originals.files or any(held.prices or held.downloads for held in self.databases)
        )


def keep_and_save(
    connection: psycopg.Connection,
    store: OriginalStore,
    reader: Reader,
    original: Original,
    read_pools: PoolReader = PriceSource.read_pools,
) -> Saved:
    """Store a response before reading it, then save its prices and what any pool held.

    Every download goes through here, so that a rebuild repeats exactly what it did.
    """
    store.save(original)
    prices, minutes = _read_prices(reader, original), _read_minutes(read_pools, original)
    with connection.transaction():
        save_minutes(connection, minutes)
        return save_prices(connection, prices)


def keep_and_list(
    store: OriginalStore, source: PriceSource, share: Share, expiry: date
) -> list[Option]:
    """The options on a share that expire on one day, storing each response before reading it."""
    found: list[Option] = []
    for original in source.list_options(share, expiry):
        store.save(original)
        found += source.read_options(original)
    return found


def rebuild(
    databases: Databases,
    store: OriginalStore,
    readers: Mapping[str, Reader],
    accept_fewer: Callable[[Sequence[Rebuilt]], bool],
    pool_readers: Mapping[str, PoolReader] = MappingProxyType({}),
) -> list[Rebuilt]:
    """Replace the prices of every source that has originals, or change nothing at all.

    If any source would end up with fewer prices than it has now, `accept_fewer` decides. Each
    price goes to the database that should hold it now, whichever one it was in before. What pools
    held is made again for the sources in `pool_readers`, and left alone for any other.
    """
    with together(databases):
        for _, connection in databases.each:
            # A hosted database would otherwise hang up while it waits for the local one.
            connection.execute("SET LOCAL idle_in_transaction_session_timeout = 0")
            # Nothing else can change prices until this ends, though they can still be read.
            connection.execute(
                "LOCK TABLE engine.price, engine.pool_minute IN SHARE ROW EXCLUSIVE MODE"
            )
        sources = store.sources()
        if unknown := [source for source in sources if source not in readers]:
            raise RebuildError(f"The engine can't read originals from {', '.join(unknown)}.")
        results = [
            _rebuild_one(databases, store, readers[name], pool_readers.get(name), name)
            for name in sources
        ]
        if any(result.after < result.before for result in results) and not accept_fewer(results):
            raise RebuildError("Cancelled.")
    return results


def sources_with_prices(databases: Databases) -> list[str]:
    names = {
        name
        for _, connection in databases.each
        for (name,) in connection.execute("SELECT DISTINCT source FROM engine.price")
    }
    return sorted(names)


def holdings(databases: Databases, store: OriginalStore, source: str) -> Holdings:
    check_source(source)
    found = tuple(_holding(place, connection, source) for place, connection in databases.each)
    return Holdings(store.size(source), found)


def _holding(place: str, connection: psycopg.Connection, source: str) -> Holding:
    row = connection.execute(
        "SELECT count(*), min(starts_at), max(starts_at),"
        " (SELECT count(*) FROM engine.download WHERE source = %(source)s)"
        " FROM engine.price WHERE source = %(source)s",
        {"source": source},
    ).fetchone()
    assert row is not None  # noqa: S101
    prices, first, last, downloads = row
    return Holding(place, prices, first, last, downloads)


def delete_source(databases: Databases, store: OriginalStore, source: str) -> None:
    """Delete a source's prices, download history and originals. It can safely be run again.

    The connections must be in autocommit mode, so that the originals, which could bring the
    rest back, only go once the databases have finished.
    """
    if not all(connection.autocommit for _, connection in databases.each):
        raise ValueError("delete_source needs connections in autocommit mode.")
    check_source(source)
    with together(databases):
        for _, connection in databases.each:
            connection.execute("DELETE FROM engine.price WHERE source = %s", (source,))
            # Without this, a later download would think it already had these prices.
            connection.execute("DELETE FROM engine.download WHERE source = %s", (source,))
            connection.execute("DELETE FROM engine.pool WHERE source = %s", (source,))
            connection.execute("DELETE FROM engine.pool_minute WHERE source = %s", (source,))
    store.delete(source)


@contextmanager
def together(databases: Databases) -> Iterator[None]:
    """One transaction in each database. A problem in either undoes both.

    Only a connection lost while they finish could leave one done and the other not. Running the
    command again then puts it right.
    """
    with ExitStack() as transactions:
        for _, connection in databases.each:
            transactions.enter_context(connection.transaction())
        yield


def _save(databases: Databases, prices: Iterable[Price]) -> None:
    """Save each price in the database that holds its instrument."""
    split: dict[psycopg.Connection, list[Price]] = {}
    for price in prices:
        split.setdefault(databases.holding(price.instrument), []).append(price)
    for connection, part in split.items():
        save_prices(connection, part)


def _read_prices(reader: Reader, original: Original) -> list[Price]:
    prices = list(reader(original))
    if any(price.source != original.source for price in prices):
        raise PriceError(f"A response from {original.source} gave another source's prices.")
    return prices


def _read_minutes(reader: PoolReader, original: Original) -> list[PoolMinute]:
    minutes = list(reader(original))
    if any(minute.source != original.source for minute in minutes):
        raise PriceError(f"A response from {original.source} gave another source's pools.")
    return minutes


def _rebuild_one(
    databases: Databases,
    store: OriginalStore,
    reader: Reader,
    read_pools: PoolReader | None,
    source: str,
) -> Rebuilt:
    if read_pools:
        for _, connection in databases.each:
            connection.execute("DELETE FROM engine.pool_minute WHERE source = %s", (source,))
    before = sum(
        connection.execute("DELETE FROM engine.price WHERE source = %s", (source,)).rowcount
        for _, connection in databases.each
    )
    originals = 0
    refused = []
    for path, original in store.load(source):
        originals += 1
        try:
            prices = _read_prices(reader, original)
            minutes = _read_minutes(read_pools, original) if read_pools else []
            _save(databases, prices)
            if minutes:
                save_minutes(databases.holding(minutes[0].pool), minutes)
        except PriceError as error:
            # It was refused when it was downloaded too, so it never added any prices.
            refused.append(Refused(path, str(error)))
    after = sum(held.prices for held in holdings(databases, store, source).databases)
    return Rebuilt(source, originals, before, after, tuple(refused))
