"""Carrying on after a stop, with SYNTHETIC prices from a made-up source."""

import os
from collections.abc import Iterable, Iterator, Mapping
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from itertools import pairwise
from typing import ClassVar, Self

import psycopg
import pytest

from trade_engine import __main__ as commands
from trade_engine.database import connect
from trade_engine.downloads import (
    DownloadError,
    download,
    start_downloading,
    still_needed,
    stored,
)
from trade_engine.instruments import Instrument, Option, Share
from trade_engine.originals import Original, open_store
from trade_engine.price_source import Offers, PriceSource, SourceError
from trade_engine.price_store import load_prices
from trade_engine.prices import Price, PriceKind

SPY = Share("SPY")
START = datetime(2025, 11, 20, tzinfo=UTC)
END = datetime(2026, 2, 10, tzinfo=UTC)


class Daily(PriceSource):
    """One price a day at 15:00, one response a day. It can stop with an error on one day."""

    name: ClassVar[str] = "daily"
    offers: ClassVar[Offers] = Offers(
        instruments=frozenset({Share}), kinds=frozenset({PriceKind.TRADE})
    )

    def __init__(self, stop: datetime | None = None, error: BaseException | None = None) -> None:
        self.stop = stop
        self.error = error or SourceError("It broke.")

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls()

    def available(self, now: datetime) -> tuple[datetime, datetime]:
        return START, END

    def list_instruments(self) -> Iterable[Instrument]:
        return [SPY]

    def list_options(self, share: Share, expiry: date) -> Iterator[Original]:
        return iter(())

    @staticmethod
    def read_options(original: Original) -> Iterable[Option]:
        return []

    def _fetch(self, instrument: Instrument, start: datetime, end: datetime) -> Iterator[Original]:
        while start < end:
            if start == self.stop:
                raise self.error
            yield Original(
                source=self.name,
                request="/",
                received_at=END,
                body=(start + timedelta(hours=15)).isoformat().encode(),
            )
            start += timedelta(days=1)

    @staticmethod
    def read(original: Original) -> Iterable[Price]:
        starts_at = datetime.fromisoformat(original.body.decode())
        one = Decimal(1)
        yield Price(
            instrument=SPY,
            source=original.source,
            kind=PriceKind.TRADE,
            starts_at=starts_at,
            known_at=starts_at + timedelta(minutes=1),
            open=one,
            high=one,
            low=one,
            close=one,
        )


@pytest.fixture
def committed(database: psycopg.Connection, empty_database: str) -> Iterator[psycopg.Connection]:
    with connect(os.environ) as connection:
        connection.autocommit = True
        assert connection.info.dbname == empty_database
        yield connection
        connection.execute("TRUNCATE engine.price, engine.download, engine.instrument CASCADE")


def run(connection: psycopg.Connection, source: PriceSource, end: datetime = END) -> int:
    parts = still_needed(connection, source, SPY, START, end)
    store = open_store(os.environ)
    return sum(download(connection, store, source, SPY, part) for part in parts)


def days(connection: psycopg.Connection) -> list[datetime]:
    prices = load_prices(connection, SPY, source="daily", start=START, end=END)
    return [price.starts_at - timedelta(hours=15) for price in prices]


EVERY_DAY = [START + timedelta(days=day) for day in range((END - START).days)]


def test_a_long_download_is_split_by_month(committed: psycopg.Connection) -> None:
    months = [(2025, 12), (2026, 1), (2026, 2)]
    firsts = [datetime(year, month, 1, tzinfo=UTC) for year, month in months]
    ends = [START, *firsts, END]
    parts = still_needed(committed, Daily(), SPY, START, END)
    assert parts == list(pairwise(ends))


def test_nothing_is_missed_or_repeated_after_an_error(committed: psycopg.Connection) -> None:
    stop = datetime(2025, 12, 15, tzinfo=UTC)
    with pytest.raises(SourceError):
        run(committed, Daily(stop))
    assert days(committed) == EVERY_DAY[: EVERY_DAY.index(stop)]
    assert run(committed, Daily()) == len(EVERY_DAY) - 11  # November was already finished.
    assert days(committed) == EVERY_DAY
    assert run(committed, Daily()) == 0
    found = stored(committed, Daily(), SPY)
    assert found.prices == len(EVERY_DAY)
    records = committed.execute(
        "SELECT status, prices_received, problem FROM engine.download ORDER BY id"
    ).fetchall()
    assert records[:2] == [("done", 11, None), ("failed", 14, "It broke.")]
    assert {status for status, *_ in records[2:]} == {"done"}


def test_a_later_run_only_asks_for_what_is_new(committed: psycopg.Connection) -> None:
    run(committed, Daily(), END - timedelta(days=3))
    assert still_needed(committed, Daily(), SPY, START, END) == [(END - timedelta(days=3), END)]
    earlier = START - timedelta(days=2)
    assert still_needed(committed, Daily(), SPY, earlier, START) == [(earlier, START)]


def test_a_cut_off_download_is_tidied_up_and_done_again(committed: psycopg.Connection) -> None:
    """Such as when the computer turns off, so nothing gets to record the failure."""
    with pytest.raises(KeyboardInterrupt):
        run(committed, Daily(START + timedelta(days=3), KeyboardInterrupt()))
    assert committed.execute("SELECT status FROM engine.download").fetchall() == [("running",)]
    start_downloading(committed, Daily())
    row = committed.execute("SELECT status, problem FROM engine.download").fetchone()
    assert row == ("failed", "It was stopped before it finished.")
    run(committed, Daily())
    assert days(committed) == EVERY_DAY


def test_two_downloads_cannot_run_at_once(committed: psycopg.Connection) -> None:
    start_downloading(committed, Daily())
    with connect(os.environ) as other:
        other.autocommit = True
        with pytest.raises(DownloadError, match="already running"):
            start_downloading(other, Daily())


def test_it_needs_a_connection_that_keeps_finished_work(database: psycopg.Connection) -> None:
    with pytest.raises(ValueError, match="autocommit"):
        start_downloading(database, Daily())


def test_the_command_can_be_stopped_and_run_again(
    committed: psycopg.Connection,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    stopped = Daily(START + timedelta(days=20), KeyboardInterrupt())
    monkeypatch.setattr(commands, "open_source", lambda _: stopped)
    assert commands.main(["download"]) == 1
    assert "running it again carries on" in capsys.readouterr().err
    monkeypatch.setattr(commands, "open_source", lambda _: Daily())
    assert commands.main(["download"]) == 0
    assert days(committed) == EVERY_DAY
    assert f"{len(EVERY_DAY)} prices, from 2025-11-20 15:00 to 2026-02-09 15:00" in (
        capsys.readouterr().out
    )


def test_checking_the_settings_names_the_database(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("PRICE_SOURCE", "sample")
    assert commands.main() == 0
    assert "saved in the local database" in capsys.readouterr().out
    monkeypatch.setenv("HOSTED_DATABASE_URL", "SYNTHETIC-pw")
    assert commands.main() == 0
    shown = capsys.readouterr().out
    assert "saved in the hosted database" in shown
    assert "SYNTHETIC-pw" not in shown
