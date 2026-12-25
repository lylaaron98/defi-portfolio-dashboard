"""The engine's commands. On its own, `python -m trade_engine` checks the settings."""

import argparse
import os
import sys
import threading
from collections.abc import Iterable, Mapping, Sequence
from contextlib import closing
from datetime import UTC, datetime

import psycopg

from trade_engine.adapters import (
    ALERTS,
    NEWS_SOURCES,
    PRICE_SOURCE,
    READERS,
    chosen_live_source,
    chosen_source,
    open_live_source,
    open_source,
)
from trade_engine.alerts import AlertError
from trade_engine.data_check import DayReport, check_options, check_prices
from trade_engine.data_report import (
    Summary,
    comparison,
    delete_reports,
    describe,
    report_files,
    report_folder,
    write_report,
)
from trade_engine.database import (
    Databases,
    connect,
    connect_local,
    has_local,
    open_databases,
    place,
    uses_hosted,
)
from trade_engine.downloads import (
    DownloadError,
    Stored,
    download,
    start_downloading,
    still_needed,
    stored,
)
from trade_engine.instruments import Instrument, InstrumentError, Share
from trade_engine.live import LiveError
from trade_engine.live_screen import instrument_named, show
from trade_engine.market_hours import MarketHoursError
from trade_engine.news_watch import watch
from trade_engine.option_downloads import (
    Plan,
    download_options,
    load_choice,
    make_plan,
    stored_options,
)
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
    commands.add_parser("download-options", help="the same for options, after the share prices")
    commands.add_parser("check-prices", help="list gaps and odd prices, apart from options")
    commands.add_parser("check-options", help="the same for options")
    commands.add_parser("rebuild", help="make the price table again from the originals")
    delete = commands.add_parser("delete-source", help="delete everything from one source")
    delete.add_argument("source")
    live = commands.add_parser("live", help="show prices as they change, without storing them")
    live.add_argument("names", nargs="+", metavar="name", help="such as SPY, or an option's id")
    commands.add_parser("serve", help="give prices to the app, on this computer only")
    commands.add_parser("live-sign-in", help="approve reading live prices, in a browser")
    commands.add_parser("news", help="collect official news and send alerts, until stopped")
    commands.add_parser("news-test", help="send a test alert, or say what's left to set up")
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
            if uses_hosted(os.environ):
                ready = "" if has_local(os.environ) else ", which isn't set up yet"
                _say(f"Option prices are saved in the local database{ready}.")
            return 0
        if chosen.command == "live":
            return _live([instrument_named(name) for name in chosen.names])
        if chosen.command == "serve":
            return _serve()
        if chosen.command == "live-sign-in":
            chosen_live_source(os.environ).sign_in(os.environ, _say)
            return 0
        if chosen.command == "news":
            return _news()
        if chosen.command == "news-test":
            _say(ALERTS.check(os.environ))
            return 0
        if chosen.command == "check-prices":
            # Options are left out, so the local database needn't be running for hosted prices.
            with connect(os.environ) as connection:
                connection.read_only = True
                name = chosen_source(os.environ).name
                return _show_check("prices", name, check_prices(connection, name))
        if chosen.command == "check-options":
            with open_databases(os.environ) as databases:
                name = chosen_source(os.environ).name
                return _show_check("options", name, check_options(databases, name))
        store = open_store(os.environ)
        if chosen.command == "download":
            source = open_source(os.environ)
            with connect(os.environ) as connection:
                connection.autocommit = True
                return _download(connection, store, source)
        if chosen.command == "download-options":
            return _download_options(store, open_source(os.environ))
        with open_databases(os.environ) as databases:
            if chosen.command == "rebuild":
                return _rebuild(databases, store)
            return _delete(databases, store, chosen.source)
    except psycopg.errors.UndefinedTable:
        problem = "A database in use has no tables yet. Run `make migrate` first."
    except (
        SettingsError,
        InstrumentError,
        LiveError,
        PriceError,
        OriginalError,
        RebuildError,
        DownloadError,
        AlertError,
        MarketHoursError,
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
        _say(f"  {instrument.id}: {_summary(found)}")
    return 0


def _download_options(store: OriginalStore, source: PriceSource) -> int:
    choice = load_choice(os.environ)
    shares = [share for share in source.list_instruments() if isinstance(share, Share)]
    _say(
        f"Options from {source.name}: the {choice.strikes} strikes nearest each day's opening"
        f" price, their last {choice.sessions} trading days, for the last full"
        f" {'month' if choice.months == 1 else f'{choice.months} months'}."
    )
    with connect_local(os.environ) as options:
        options.autocommit = True
        # The share prices are only needed to plan, so a hosted database can sleep after this.
        with connect(os.environ) as connection:
            now = datetime.now(UTC)
            plans = [make_plan(connection, options, source, share, choice, now) for share in shares]
        for plan in plans:
            _say(f"  {plan.share.symbol}: {_describe(plan, source)}")
        seconds = sum(plan.requests for plan in plans) * source.offers.seconds_a_request
        if seconds:
            _say(
                f"That's about {_duration(seconds)} in all. If it stops, run it again to carry on."
            )
        download_options(options, store, source, plans, choice, _say)
        _say("Now stored in the LOCAL database, with times in UTC:")
        for share in shares:
            contracts, found = stored_options(options, source, share)
            _say(f"  {share.symbol}: {contracts:,} contracts with {_summary(found)}")
    return 0


def _describe(plan: Plan, source: PriceSource) -> str:
    if not plan.expiries:
        return f"all {plan.finished} expiry days are finished."
    done = f", {plan.finished} finished" if plan.finished else ""
    seconds = plan.requests * source.offers.seconds_a_request
    return (
        f"{len(plan.expiries)} expiry days to do{done}. Up to {plan.requests:,} requests,"
        f" about {_duration(seconds)}."
    )


def _duration(seconds: float) -> str:
    hours, minutes = divmod(max(1, round(seconds / 60)), 60)
    return f"{hours} h {minutes} min" if hours else f"{minutes} min"


def _summary(found: Stored) -> str:
    if not found.prices:
        return "0 prices"
    return (
        f"{found.prices:,} prices, from {found.first:%Y-%m-%d %H:%M} to {found.last:%Y-%m-%d %H:%M}"
    )


def _show_check(what: str, source: str, reports: Iterable[DayReport]) -> int:
    folder = report_folder(os.environ, source)
    _say(f"Checking the {what} stored from {source}.")
    summaries = write_report(folder, what, reports)
    if not summaries:
        _say(f"No {what} from {source} are stored, and no download was started.")
        return 1
    for name, summary in summaries.items():
        for line in describe(name, summary):
            _say(line)
    _show_comparison(summaries)
    _say("Every gap and problem, with its reason:")
    for file in report_files(folder, what):
        _say(f"  {file}")
    return 0


def _show_comparison(summaries: Mapping[str, Summary]) -> None:
    rows = [line for name, summary in summaries.items() for line in comparison(name, summary)]
    if rows:
        _say("To compare with another chart's daily candles, main session only and unadjusted:")
        _say(f"  {'':<16}{'day':<10}  {'high':>9}  {'low':>9}  {'close':>9}")
        for row in rows:
            _say(row)
        _say("  The close is the last minute's, so an official close can differ by a few cents.")


def _live(wanted: Sequence[Instrument]) -> int:
    try:
        with closing(open_live_source(os.environ).watch(wanted)) as quotes:
            show(quotes, wanted, sys.stdout)
    except KeyboardInterrupt:
        _say("")
    return 0


def _news() -> int:
    stop = threading.Event()
    try:
        watch(os.environ, NEWS_SOURCES, ALERTS.from_settings(os.environ), _say, stop)
    except KeyboardInterrupt:
        _say("")
    finally:
        stop.set()
    return 0


def _serve() -> int:
    with PriceServer(os.environ) as server:
        _say(f"Giving prices to the app from the {place(os.environ)} database.")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            _say("")
    return 0


def _rebuild(databases: Databases, store: OriginalStore) -> int:
    for where, _ in databases.each:
        _say(f"Rebuilding prices in the {where} database.")
    results = rebuild(databases, store, READERS, _accept_fewer)
    for result in results:
        _say(f"{result.source}: {result.after:,} prices from {result.originals:,} originals.")
        for refused in result.refused:
            _say(f"  Skipped {refused.path.name}: {refused.reason}")
    rebuilt = {result.source for result in results}
    for source in sources_with_prices(databases):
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


def _delete(databases: Databases, store: OriginalStore, source: str) -> int:
    found = holdings(databases, store, source)
    if found.empty:
        places = " or ".join(held.place for held in found.databases)
        _say(f"Nothing from {source} is stored here or in the {places} database.")
        return 1
    _say(f"This deletes everything from {source}:")
    _say(f"  Originals: {found.originals.files:,} ({found.originals.bytes / 1e6:,.1f} MB)")
    _say(f"    in {store.folder(source)}")
    for held in found.databases:
        dates = f", from {held.first:%Y-%m-%d} to {held.last:%Y-%m-%d}" if held.prices else ""
        _say(f"  Prices: {held.prices:,}{dates}")
        _say(f"    in the {held.place.upper()} database")
        _say(f"  Download records: {held.downloads:,}, also in the {held.place} database")
    _say("  Reports on its gaps and odd prices, if there are any")
    _say("Other sources, simulation results and any other database aren't touched.")
    _say("It can't be undone.")
    if _ask(f"Type {source} to delete it. Anything else changes nothing: ") != source:
        _say("Nothing was deleted.")
        return 1
    delete_source(databases, store, source)
    delete_reports(os.environ, source)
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
