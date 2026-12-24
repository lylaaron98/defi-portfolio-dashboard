"""The engine's commands. On its own, `python -m trade_engine` checks the settings."""

import argparse
import os
import sys
from collections.abc import Sequence
from contextlib import closing
from datetime import UTC, datetime

import psycopg

from trade_engine.adapters import (
    PRICE_SOURCE,
    READERS,
    chosen_live_source,
    chosen_source,
    open_live_source,
    open_source,
)
from trade_engine.database import connect, place
from trade_engine.downloads import (
    DownloadError,
    download,
    start_downloading,
    still_needed,
    stored,
)
from trade_engine.instruments import Instrument, InstrumentError
from trade_engine.live import LiveError
from trade_engine.live_screen import instrument_named, show
from trade_engine.originals import OriginalError, OriginalStore, open_store
from trade_engine.price_source import PriceSource, SourceError
from trade_engine.prices import PriceError
from trade_engine.server import PriceServer
from trade_engine.settings import SettingsError, load_settings
from trade_engine.sources import (
    RebuildError,
    Rebuilt,
    delete_source,
    holdings,
    rebuild,
    sources_with_prices,
)


def main(arguments: Sequence[str] = ()) -> int:
    parser = argparse.ArgumentParser(prog="python -m trade_engine")
    commands = parser.add_subparsers(dest="command")
    commands.add_parser("download", help="download past prices, or carry on where it stopped")
    commands.add_parser("rebuild", help="make the price table again from the originals")
    delete = commands.add_parser("delete-source", help="delete everything from one source")
    delete.add_argument("source")
    live = commands.add_parser("live", help="show prices as they change, without storing them")
    live.add_argument("names", nargs="+", metavar="name", help="such as SPY, or an option's id")
    commands.add_parser("serve", help="give prices to the app, on this computer only")
    commands.add_parser("live-sign-in", help="approve reading live prices, in a browser")
    chosen = parser.parse_args(arguments)
    try:
        settings = load_settings(os.environ)
        if chosen.command is None:
            if os.environ.get(PRICE_SOURCE):
                prices = f"Prices come from {chosen_source(os.environ).name}."
            else:
                prices = f"No price source is chosen. Set {PRICE_SOURCE} in .env."
            _say(f"Engine ready in {settings.trading_mode} mode.")
            _say(prices)
            _say(f"Prices are saved in the {place(os.environ)} database.")
            return 0
        if chosen.command == "live":
            return _live([instrument_named(name) for name in chosen.names])
        if chosen.command == "serve":
            return _serve()
        if chosen.command == "live-sign-in":
            chosen_live_source(os.environ).sign_in(os.environ, _say)
            return 0
        store = open_store(os.environ)
        source = open_source(os.environ) if chosen.command == "download" else None
        with connect(os.environ) as connection:
            connection.autocommit = True
            if source:
                return _download(connection, store, source)
            if chosen.command == "rebuild":
                return _rebuild(connection, store)
            return _delete(connection, store, chosen.source)
    except psycopg.errors.UndefinedTable:
        problem = f"The {place(os.environ)} database has no tables yet. Run `make migrate` first."
    except (
        SettingsError,
        InstrumentError,
        LiveError,
        PriceError,
        OriginalError,
        RebuildError,
        DownloadError,
    ) as error:
        problem = str(error)
    except SourceError as error:
        problem = f"{error} What was finished is kept. Run it again to carry on."
    except KeyboardInterrupt:
        problem = "Stopped. What was finished is kept, and running it again carries on."
    except (psycopg.Error, OSError) as error:
        problem = f"Stopped by a problem, so run it again once it's fixed. {error}"
    sys.stderr.write(f"{problem}\n")
    return 1


def _download(connection: psycopg.Connection, store: OriginalStore, source: PriceSource) -> int:
    start_downloading(connection, source)
    _say(f"Downloading from {source.name} into the {place(os.environ).upper()} database.")
    start, end = source.available(datetime.now(UTC))
    instruments = list(source.list_instruments())
    for instrument in instruments:
        needed = still_needed(connection, source, instrument, start, end)
        if not needed:
            _say(f"{instrument.id}: nothing new to download.")
        for number, stretch in enumerate(needed, 1):
            received = download(connection, store, source, instrument, stretch)
            dates = f"{stretch[0]:%Y-%m-%d} to {stretch[1]:%Y-%m-%d}"
            _say(f"{instrument.id}: {number} of {len(needed)}, {dates}, {received:,} prices.")
    _say("Now stored, with times in UTC:")
    for instrument in instruments:
        found = stored(connection, source, instrument)
        if found.prices:
            dates = f", from {found.first:%Y-%m-%d %H:%M} to {found.last:%Y-%m-%d %H:%M}"
        else:
            dates = ""
        _say(f"  {instrument.id}: {found.prices:,} prices{dates}")
    return 0


def _live(wanted: Sequence[Instrument]) -> int:
    try:
        with closing(open_live_source(os.environ).watch(wanted)) as quotes:
            show(quotes, wanted, sys.stdout)
    except KeyboardInterrupt:
        _say("")
    return 0


def _serve() -> int:
    with PriceServer(os.environ) as server:
        _say(f"Giving prices to the app from the {place(os.environ)} database.")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            _say("")
    return 0


def _rebuild(connection: psycopg.Connection, store: OriginalStore) -> int:
    _say(f"Rebuilding prices in the {place(os.environ)} database.")
    results = rebuild(connection, store, READERS, _accept_fewer)
    for result in results:
        _say(f"{result.source}: {result.after:,} prices from {result.originals:,} originals.")
        for refused in result.refused:
            _say(f"  Skipped {refused.path.name}: {refused.reason}")
    rebuilt = {result.source for result in results}
    for source in sources_with_prices(connection):
        if source not in rebuilt:
            _say(f"{source}: left as it was, because it has no originals here.")
    _say("Done.")
    return 0


def _accept_fewer(results: Sequence[Rebuilt]) -> bool:
    _say("The originals here give fewer prices than the database has now:")
    for result in results:
        if result.after < result.before:
            _say(f"  {result.source}: {result.after:,} instead of {result.before:,}")
    return _ask("Type yes to keep the smaller set. Anything else changes nothing: ") == "yes"


def _delete(connection: psycopg.Connection, store: OriginalStore, source: str) -> int:
    found = holdings(connection, store, source)
    where = place(os.environ)
    if found.empty:
        _say(f"Nothing from {source} is stored here or in the {where} database.")
        return 1
    dates = f", from {found.first:%Y-%m-%d} to {found.last:%Y-%m-%d}" if found.prices else ""
    _say(f"This deletes everything from {source}:")
    _say(f"  Originals: {found.originals.files:,} ({found.originals.bytes / 1e6:,.1f} MB)")
    _say(f"    in {store.folder(source)}")
    _say(f"  Prices: {found.prices:,}{dates}")
    _say(f"    in the {where.upper()} database")
    _say(f"  Download records: {found.downloads:,}, also in the {where} database")
    _say("Other sources, simulation results and any other database aren't touched.")
    _say("It can't be undone.")
    if _ask(f"Type {source} to delete it. Anything else changes nothing: ") != source:
        _say("Nothing was deleted.")
        return 1
    delete_source(connection, store, source)
    _say(f"Deleted everything from {source}.")
    return 0


def _ask(question: str) -> str:
    try:
        return input(question).strip()
    except EOFError:
        _say("")
        return ""


def _say(line: str) -> None:
    sys.stdout.write(f"{line}\n")


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
