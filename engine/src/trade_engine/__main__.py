"""The engine's commands. On its own, `python -m trade_engine` checks the settings."""

import argparse
import os
import sys
import threading
from collections.abc import Callable, Iterable, Mapping, Sequence
from contextlib import closing
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from getpass import getpass
from pathlib import Path

import psycopg

from trade_engine.adapters import (
    ALERTS,
    HEADLINE_SOURCES,
    MADE_UP_SOURCE,
    NEWS_SOURCES,
    POOL_READERS,
    PRICE_SOURCE,
    READERS,
    SIMULATOR,
    SOURCES,
    chosen_live_source,
    chosen_source,
    group_source,
    open_live_source,
    open_source,
)
from trade_engine.alerts import AlertError
from trade_engine.backups import (
    KEPT,
    Backup,
    BackupError,
    Contents,
    backup_files,
    backup_folder,
    backups_with,
    kept_stores,
    make_backup,
    read_contents,
    remove_old,
    restore_backup,
)
from trade_engine.costs import (
    CostError,
    Costs,
    GapSize,
    Side,
    load_account,
    load_costs,
    load_network_fees,
    total,
    units,
)
from trade_engine.data_check import (
    DayReport,
    check_options,
    check_prices,
    checked_days,
    instruments_checked,
    stored_days,
)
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
    connect_for,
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
    not_downloaded,
    start_downloading,
    still_needed,
    stored,
)
from trade_engine.final_check import Part, split_dates
from trade_engine.groups import GroupError
from trade_engine.headlines import chosen
from trade_engine.instruments import (
    CryptoPair,
    Instrument,
    InstrumentError,
    Option,
    OptionType,
    Pool,
    Share,
)
from trade_engine.live import LiveError
from trade_engine.live_screen import instrument_named, show
from trade_engine.market_hours import MarketHoursError, previous_session
from trade_engine.news_watch import watch
from trade_engine.option_downloads import (
    Plan,
    download_options,
    load_choice,
    make_plan,
    stored_options,
)
from trade_engine.option_prices import OptionPrices, StoredOptions
from trade_engine.option_simulator import simulate_options
from trade_engine.originals import OriginalError, OriginalStore, open_store
from trade_engine.pool_report import position_lines, swap_lines
from trade_engine.pool_simulator import (
    PoolError,
    simulate_position,
    simulate_swap,
)
from trade_engine.pools import ALL_PRICES, PoolDetails, load_minutes, load_pools, save_pools
from trade_engine.price_source import PriceSource, SourceError
from trade_engine.prices import Price, PriceError
from trade_engine.result_report import check_lines, compare, describe_test, trade_lines
from trade_engine.result_store import (
    Saved,
    check_ready,
    list_tests,
    load_test,
    save_test,
    stored_now,
    trust_in,
    uses,
)
from trade_engine.results import Run, record
from trade_engine.rule import Action
from trade_engine.rule_files import RuleError, decisions, load_rule
from trade_engine.server import PriceServer
from trade_engine.settings import PRIVATE_DIR, Settings, SettingsError, load_settings
from trade_engine.simulator import Simulator, SimulatorError, Test, simulate
from trade_engine.sources import (
    RebuildError,
    Rebuilt,
    delete_source,
    holdings,
    rebuild,
    sources_with_prices,
)
from trade_engine.usable_days import UsableDays


def main(arguments: Sequence[str] = ()) -> int:
    parser = argparse.ArgumentParser(prog="python -m trade_engine")
    commands = parser.add_subparsers(dest="command")
    fetch = commands.add_parser("download", help="download past prices, or carry on")
    commands.add_parser("download-options", help="the same for options, after the share prices")
    check = commands.add_parser("check-prices", help="list gaps and odd prices, except options")
    commands.add_parser("check-options", help="the same for options")
    commands.add_parser("rebuild", help="make the price table again from the originals")
    delete = commands.add_parser("delete-source", help="delete everything from one source")
    delete.add_argument("source")
    commands.add_parser("backup", help="back up the databases, originals and private folder")
    restore = commands.add_parser("restore", help="put a backup into an empty setup")
    restore.add_argument("backup", nargs="?", help="its file name, or nothing for the newest")
    rule = commands.add_parser("check-rule", help="see if a trading rule can be used")
    rule.add_argument("rule", help="its file name in your private folder's rules, without .py")
    test = commands.add_parser("simulate", help="test a trading rule on the stored prices")
    test.add_argument("rule", help="its file name in your private folder's rules, without .py")
    test.add_argument(
        "--final", action="store_true", help="use the dates kept for a final check, and count it"
    )
    results = commands.add_parser("results", help="list saved results, so you can compare them")
    results.add_argument("rule", nargs="?", help="only this rule's")
    result = commands.add_parser("result", help="check one saved result against its trades")
    result.add_argument("number", type=int, help="the one `results` shows")
    result.add_argument("--trades", action="store_true", help="show every trade and its prices")
    for command in (fetch, check, test):
        command.add_argument("--source", help=f"use this one instead of {PRICE_SOURCE}, once")
    position = commands.add_parser("simulate-position", help="see what a pool would have earned")
    position.add_argument("--from", dest="first", type=_day, help="its first day, as 2026-01-31")
    position.add_argument("--to", dest="last", type=_day, help="its last day")
    swap = commands.add_parser("simulate-swap", help="see what a swap would have cost")
    swap.add_argument("--sell", action="store_true", help="sell the coin, and don't buy it")
    swap.add_argument("--at", type=_day, help="the day it's at the start of, or the latest minute")
    for command, usual in ((position, "1000"), (swap, "100 1000 10000 100000")):
        command.add_argument("--pool", help="such as ETH/USDC, or every simple pool")
        command.add_argument(
            "--dollars", type=_dollars, nargs="+", default=[Decimal(each) for each in usual.split()]
        )
    live = commands.add_parser("live", help="show prices as they change, without storing them")
    live.add_argument("names", nargs="+", metavar="name", help="such as SPY, or an option's id")
    commands.add_parser("check-costs", help="check your fee settings, with example trades")
    commands.add_parser("serve", help="give prices to the app, on this computer only")
    commands.add_parser("live-sign-in", help="approve reading live prices, in a browser")
    commands.add_parser("news", help="collect official news and send alerts, until stopped")
    commands.add_parser("news-test", help="send a test alert, or say what's left to set up")
    commands.add_parser("groups", help="sign in to read your chat groups, and pick which to show")
    commands.add_parser("groups-out", help="end that sign-in and forget it")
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
                _say(f"Option, crypto and pool prices are saved in the local database{ready}.")
            if settings.private_folder is None:
                _say(f"No private folder is set, so the made-up examples are used. ({PRIVATE_DIR})")
            else:
                missing = "" if settings.private_folder.is_dir() else ", which isn't there"
                _say(f"Your own files come from {settings.private_folder}{missing}.")
            return 0
        if chosen.command == "check-rule":
            return _check_rule(settings, chosen.rule)
        if chosen.command == "check-costs":
            return _check_costs(settings)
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
        if chosen.command == "groups":
            group_source().set_up(os.environ, _ask, getpass, _say)
            return 0
        if chosen.command == "groups-out":
            group_source().sign_out(os.environ, _say)
            return 0
        if chosen.command == "check-prices":
            source_type = _source_for(chosen.source)
            with connect_for(os.environ, _kinds(source_type)) as (_, connection):
                connection.read_only = True
                name = source_type.name
                return _show_check("prices", name, check_prices(connection, name))
        if chosen.command == "check-options":
            with open_databases(os.environ) as databases:
                name = chosen_source(os.environ).name
                return _show_check("options", name, check_options(databases, name))
        if chosen.command == "simulate":
            return _simulate(
                settings,
                chosen.rule,
                _source_for(chosen.source),
                Part.FINAL if chosen.final else Part.PRACTICE,
            )
        if chosen.command == "simulate-position":
            return _positions(settings, chosen.pool, chosen.dollars, chosen.first, chosen.last)
        if chosen.command == "simulate-swap":
            return _swaps(settings, chosen.pool, chosen.dollars, chosen.at, selling=chosen.sell)
        if chosen.command == "results":
            return _results(chosen.rule)
        if chosen.command == "result":
            return _result(chosen.number, trades=chosen.trades)
        store = open_store(os.environ)
        if chosen.command == "download":
            source = open_source(_with_source(chosen.source))
            with connect_for(os.environ, _kinds(source)) as (where, connection):
                connection.autocommit = True
                return _download(connection, where, store, source)
        if chosen.command == "download-options":
            return _download_options(store, open_source(os.environ))
        with open_databases(os.environ) as databases:
            if chosen.command == "rebuild":
                return _rebuild(databases, store)
            if chosen.command == "backup":
                return _backup(databases, settings)
            if chosen.command == "restore":
                return _restore(databases, settings, chosen.backup)
            return _delete(databases, store, settings, chosen.source)
    except psycopg.errors.UndefinedTable:
        problem = "A database in use has no tables yet. Run `make migrate` first."
    except psycopg.errors.UndefinedColumn:
        problem = "A database in use has older tables. Run `make migrate` first."
    except (
        SettingsError,
        BackupError,
        RuleError,
        CostError,
        PoolError,
        SimulatorError,
        InstrumentError,
        LiveError,
        PriceError,
        OriginalError,
        RebuildError,
        DownloadError,
        AlertError,
        GroupError,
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


def _with_source(name: str | None) -> Mapping[str, str]:
    return os.environ if name is None else {**os.environ, PRICE_SOURCE: name}


def _source_for(name: str | None) -> type[PriceSource]:
    return chosen_source(_with_source(name))


def _kinds(source: PriceSource | type[PriceSource]) -> frozenset[type[Instrument]]:
    """What it has apart from options, which have commands of their own."""
    return source.offers.instruments - {Option}


def _check_costs(settings: Settings) -> int:
    load_account(settings)
    costs = load_costs(settings)
    if settings.private_folder is None:
        _say(f"These are the made-up examples, because {PRIVATE_DIR} isn't set.")
    _say("Your account and cost settings can be read. With made-up prices, in US dollars:")
    share = Share("TEST")
    option = Option(share, date(2030, 1, 18), Decimal(500), OptionType.CALL)
    _show_costs(costs, "100 shares at 500.00", share, Decimal(100), Decimal(500), "assumed")
    for size in ("narrow", "wide"):
        _show_costs(costs, "1 option contract at 2.00", option, Decimal(1), Decimal(2), size)
    if costs.crypto_gap:
        pair = CryptoPair("TEST", "USDT")
        _show_costs(costs, "0.5 coins at 3000.00", pair, Decimal("0.5"), Decimal(3000), "assumed")
    return 0


def _show_costs(
    costs: Costs, what: str, instrument: Instrument, quantity: Decimal, price: Decimal, size: str
) -> None:
    gap = costs.gap(instrument, GapSize(size)).around(price)
    _say(f"{what}, {size} gap of {gap:.2f}:")
    _say(f"  The gap costs {gap / 2 * quantity * units(instrument):.2f} each way")
    for side in Side:
        fees = costs.fees(instrument, side, quantity, price)
        _say(f"  Fees to {side}: {total(fees)}")
        for fee in fees:
            _say(f"    {fee.name}: {fee.amount:.4f}")


def _day(text: str) -> datetime:
    return datetime.combine(date.fromisoformat(text), time(), UTC)


def _dollars(text: str) -> Decimal:
    try:
        return Decimal(text)
    except InvalidOperation:
        raise argparse.ArgumentTypeError("write an amount such as 1000") from None


def _simple_pools(connection: psycopg.Connection, pair: str | None) -> list[PoolDetails]:
    simple = [pool.details for pool in load_pools(connection, 1) if pool.details.type == ALL_PRICES]
    if not simple:
        raise PoolError("No simple pools are stored. docs/pool-tests.md says how to add them.")
    found = [each for each in simple if pair in (None, f"{each.base_name}/{each.quote_name}")]
    if not found:
        names = ", ".join(f"{each.base_name}/{each.quote_name}" for each in simple)
        raise PoolError(f"There's no simple pool with that name. Choose from {names}.")
    return found


def _positions(
    settings: Settings,
    pair: str | None,
    amounts: Sequence[Decimal],
    first: datetime | None,
    last: datetime | None,
) -> int:
    fees = load_network_fees(settings)
    end = last + timedelta(days=1) if last else None
    with connect_for(os.environ, {Pool}) as (_, connection):
        connection.read_only = True
        for details in _simple_pools(connection, pair):
            minutes = load_minutes(connection, details, first, end)
            if minutes:
                # A day that's missing would leave out its fees without a word.
                gaps = not_downloaded(
                    connection,
                    details.source,
                    details.pool,
                    first or minutes[0].starts_at,
                    end or minutes[-1].starts_at,
                )
                if gaps:
                    raise PoolError(
                        f"{gaps[0][0]:%Y-%m-%d} isn't downloaded for {details.base_name}/"
                        f"{details.quote_name}, so its fees would be missing. Download it, or"
                        " choose other dates."
                    )
            for dollars in amounts:
                _say_all(position_lines(simulate_position(details, minutes, dollars, fees)))
    return 0


def _swaps(
    settings: Settings,
    pair: str | None,
    amounts: Sequence[Decimal],
    at: datetime | None,
    *,
    selling: bool,
) -> int:
    fees = load_network_fees(settings)
    with connect_for(os.environ, {Pool}) as (_, connection):
        connection.read_only = True
        for details in _simple_pools(connection, pair):
            minutes = load_minutes(connection, details, at)
            if not minutes:
                raise PoolError(
                    f"No {details.base_name}/{details.quote_name} trades are stored then."
                )
            after = minutes[0] if at else minutes[-1]
            _say_all(
                swap_lines(
                    [
                        simulate_swap(details, after, dollars, fees, selling=selling)
                        for dollars in amounts
                    ]
                )
            )
    return 0


def _say_all(lines: Iterable[str]) -> None:
    for line in lines:
        _say(line)


def _download(
    connection: psycopg.Connection, where: str, store: OriginalStore, source: PriceSource
) -> int:
    start_downloading(connection, source)
    _say(f"Downloading from {source.name} into the {where.upper()} database.")
    start, end = source.available(datetime.now(UTC))
    instruments = list(source.list_instruments())
    save_pools(connection, source.describe_pools())
    wanted = []
    for instrument in instruments:
        needed = still_needed(connection, source, instrument, start, end)
        if not needed:
            _say(f"{instrument.id}: nothing new to download.")
        wanted += [
            (stretch, instrument, f"{number} of {len(needed)}")
            for number, stretch in enumerate(needed, 1)
        ]
    if megabytes := source.offers.megabytes_a_day:
        # Every instrument in one day's file, before the next day's.
        wanted.sort(key=lambda each: each[0])
        days = len({stretch for stretch, *_ in wanted})
        if days:
            _say(
                f"{days} {'day' if days == 1 else 'days'} to do, about"
                f" {days * megabytes / 1000:,.1f} GB to fetch. Little of it is kept."
                " If it stops, run it again to carry on."
            )
    for stretch, instrument, place_in_all in wanted:
        received = download(connection, store, source, instrument, stretch)
        dates = f"{stretch[0]:%Y-%m-%d} to {stretch[1]:%Y-%m-%d}"
        _say(f"{instrument.id}: {place_in_all}, {dates}, {received:,} prices.")
    _say("Now stored, with times in UTC:")
    for instrument in instruments:
        found = stored(connection, source, instrument)
        _say(f"  {instrument.id}: {_summary(found)}")
    return 0


def _download_options(store: OriginalStore, source: PriceSource) -> int:
    choice = load_choice(os.environ)
    shares = [share for share in source.list_instruments() if isinstance(share, Share)]
    _say(
        f"Options from {source.name}: those that expired in the last full"
        f" {'month' if choice.months == 1 else f'{choice.months} months'}, over their last"
        f" {choice.sessions} trading days. Each day adds the {choice.strikes} strikes nearest"
        " that day's opening price."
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
        f"{len(plan.expiries)} expiry days to do{done}. About {plan.requests:,} requests,"
        f" or {_duration(seconds)}."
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


def _check_rule(settings: Settings, name: str) -> int:
    rule = load_rule(settings, name)
    source = open_source({PRICE_SOURCE: MADE_UP_SOURCE})
    share = next(iter(source.list_instruments()))
    originals = source.fetch(share, *source.available(datetime.now(UTC)))
    prices = [price for original in originals for price in source.read(original)]
    asked = list(decisions(rule, prices))
    if asked != list(decisions(rule, prices)):
        raise RuleError(f"The rule {name} gave two different answers to the same prices.")
    buys = sum(decision.action is not Action.SELL for decision in asked)
    _say(f"The rule {name} can be used. Its version is {rule.version}.")
    _say(f"  {rule.path}")
    _say(f"Its answers on {len(prices):,} made-up prices: BUY {buys}, SELL {len(asked) - buys}.")
    _say("That shows it runs, not whether it's any good.")
    return 0


def _simulate(settings: Settings, name: str, source_type: type[PriceSource], part: Part) -> int:
    rule = load_rule(settings, name)
    options = rule.start().trades_options
    account, costs = load_account(settings), load_costs(settings)
    simulator = SIMULATOR()
    source = source_type.name
    with connect(os.environ) as connection:
        check_ready(connection)
    _say(f"Testing the rule {name}, version {rule.version}, with {simulator.name}.")
    _say(f"Prices from {source}. Each test starts with the whole account.")
    if source == MADE_UP_SOURCE:
        _say("These prices are made up, so the result says nothing about the rule.")
    if settings.private_folder is None:
        _say(f"The account and fees are made-up examples, because {PRIVATE_DIR} isn't set.")

    def test_of(
        instrument: Share | CryptoPair,
        prices: Iterable[Price],
        options: OptionPrices | None = None,
    ) -> Test:
        return Test(
            rule=rule,
            instrument=instrument,
            source=source,
            prices=prices,
            account=account,
            costs=costs,
            options=options,
        )

    if options:
        with open_databases(os.environ) as databases:
            tested = _simulate_options(databases, simulator, source, part, test_of)
    else:
        with connect_for(os.environ, _kinds(source_type)) as (_, connection):
            connection.read_only = True
            tested = _simulate_whole(connection, simulator, source, part, test_of)
    if not tested:
        return 1
    _say("Every answer was the same when the rule ran again with later prices out of reach.")
    return 0


def _simulate_whole(
    connection: psycopg.Connection,
    simulator: Simulator,
    source: str,
    part: Part,
    test_of: Callable[..., Test],
) -> bool:
    """Test a rule that buys shares or coins themselves, and not options on them."""
    tested = False
    for instrument in instruments_checked(connection, source, options=False):
        if not isinstance(instrument, Share | CryptoPair):
            continue
        found = stored_days(connection, [instrument], source)
        if found is None:
            continue
        split = split_dates(instrument, *found)
        days = UsableDays(checked_days(connection, source, instrument, only=split.of(part)))
        test = test_of(instrument, days)
        result = simulate(simulator, test)
        _save_and_show([record(result, test, part, split.final, days.left_out)])
        tested = True
    if not tested:
        _say(f"No share or crypto prices from {source} are stored. Run `make download` first.")
    return tested


def _simulate_options(
    databases: Databases,
    simulator: Simulator,
    source: str,
    part: Part,
    test_of: Callable[..., Test],
) -> bool:
    if databases.local is None:
        raise SettingsError("Option prices are in the local database, which isn't set up.")
    for _, connection in databases.each:
        connection.execute("SET default_transaction_read_only = on")
    tested = False
    for share in _shares_in(databases.main, source):
        options = StoredOptions(databases, source, share)
        found = options.days()
        if found is None:
            continue
        split = split_dates(share, *found)
        first, last = split.of(part)
        if part is Part.PRACTICE:
            # The session before gives the first day its previous high, low and close. A final
            # check goes without, because a rule could trade in that session too.
            first = previous_session(share, first).day
        days = UsableDays(checked_days(databases.main, source, share, only=(first, last)))
        test = test_of(share, days, options)
        results = simulate_options(simulator, test)
        _save_and_show(
            [record(result, test, part, split.final, days.left_out) for result in results]
        )
        tested = True
        if options.left_out:
            _say(
                f"  Left out {len(options.left_out):,} contract-days where the data check found a"
                " mistake or an unfinished download."
            )
    if not tested:
        _say(f"No option prices from {source} are stored. Run `make download-options` first.")
    return tested


def _save_and_show(runs: Sequence[Run]) -> None:
    # Saved before it's shown, so that nobody can see a final check that wasn't counted. What's
    # shown is read back, so it's what was saved.
    with connect(os.environ) as connection:
        number = save_test(connection, runs)
        connection.commit()
        saved = load_test(connection, number)
        for line in _described(connection, saved):
            _say(line)


def _described(
    connection: psycopg.Connection, tested: Sequence[tuple[Saved, Run]]
) -> Iterable[str]:
    used = uses(connection, tested[0][0].about)
    return describe_test(tested, used, trust_in(connection, [saved for saved, _ in tested]))


def _results(rule: str | None) -> int:
    with connect(os.environ) as connection:
        connection.read_only = True
        found = list_tests(connection, rule)
        trusts = trust_in(connection, found)
    if not found:
        of = f" of the rule {rule}" if rule else ""
        _say(f"No results{of} are saved yet. Run `make simulate RULE=name` first.")
        return 1
    _say("Results under one heading were tested in the same way, so they can be compared.")
    for line in compare(found, trusts):
        _say(line)
    return 0


def _result(number: int, *, trades: bool) -> int:
    with connect(os.environ) as connection:
        connection.read_only = True
        tested = load_test(connection, number)
        if not tested:
            _say(f"There's no result {number}. `make results` lists them.")
            return 1
        about = tested[0][0].about
        for line in _described(connection, tested):
            _say(line)
        closes = stored_now(os.environ, connection, tested)
    if trades:
        for saved, run in tested:
            if about.options:
                _say(f"With the {saved.about.gap} gap:")
            for line in trade_lines(run, closes):
                _say(line)
    problems = check_lines(tested, closes)
    if problems:
        _say("This result no longer adds up:")
        for problem in problems:
            _say(f"  {problem}")
        return 1
    _say(
        "Checked: every total adds up from the trades and days, and every price it used is still"
        " stored and the same."
    )
    return 0


def _shares_in(connection: psycopg.Connection, source: str) -> list[Share]:
    found = instruments_checked(connection, source, options=False)
    return [instrument for instrument in found if isinstance(instrument, Share)]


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
        sites = chosen(os.environ, HEADLINE_SOURCES)
        watch(os.environ, NEWS_SOURCES, ALERTS.from_settings(os.environ), _say, stop, sites)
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
    results = rebuild(databases, store, READERS, _accept_fewer, POOL_READERS)
    for result in results:
        _say(f"{result.source}: {result.after:,} prices from {result.originals:,} originals.")
        for refused in result.refused:
            _say(f"  Skipped {refused.path.name}: {refused.reason}")
        if source_type := SOURCES.get(result.source):
            for details in source_type.describe_pools():
                save_pools(databases.holding(details.pool), [details])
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


def _backup(databases: Databases, settings: Settings) -> int:
    stores = kept_stores(os.environ)
    folder = backup_folder(os.environ, settings.private_folder)
    earlier = backup_files(folder)
    _say("Backing up. This can take a few minutes.")
    made = make_backup(folder, databases, stores, settings.private_folder, datetime.now(UTC))
    _say(f"Saved and checked {made.path} ({made.path.stat().st_size / 1e6:,.1f} MB).")
    _describe_backup(made.contents)
    if uses_hosted(os.environ) and not has_local(os.environ):
        _say("The local database isn't set up, so no option prices were included.")
    if made.contents.private_files is None:
        _say(f"No private folder was included, because {PRIVATE_DIR} isn't set.")
    if earlier:
        _compare(earlier[-1], made)
    for path in remove_old(folder):
        _say(f"Removed {path.name}, to keep the last {KEPT}.")
    return 0


def _compare(earlier: Path, made: Backup) -> None:
    try:
        before = read_contents(earlier).prices
    except (BackupError, OSError):
        _say(f"Warning: the backup before it, {earlier.name}, can't be read.")
        return
    if made.contents.prices < before:
        _say(
            f"Warning: this one has fewer prices than the last, {made.contents.prices:,} instead of"
            f" {before:,}. If you didn't expect that, copy {earlier.name} somewhere safe."
        )


def _describe_backup(contents: Contents) -> None:
    for part in contents.databases:
        prices, runs = part.tables["price"].rows, part.tables["run"].rows
        _say(f"  From the {part.place} database: {prices:,} prices and {runs:,} results")
    _say(f"  News: {contents.rows('news_item'):,}")
    _say(f"  Original downloads: {contents.originals:,}")
    _say(f"  Private files: {contents.private_files or 0:,}")


def _restore(databases: Databases, settings: Settings, name: str | None) -> int:
    stores = kept_stores(os.environ)
    folder = backup_folder(os.environ, settings.private_folder)
    found = backup_files(folder)
    if name is None and not found:
        raise BackupError(f"There are no backups in {folder}.")
    path = folder / name if name else found[-1]
    contents = read_contents(path)
    _say(f"This restores {path.name}, made {contents.made_at:%Y-%m-%d %H:%M} UTC:")
    _describe_backup(contents)
    _say("It goes into:")
    for where, connection in databases.each:
        _say(f"  the {where.upper()} database, {connection.info.dbname}")
    for store in stores.values():
        _say(f"  {store.root}")
    if settings.private_folder:
        _say(f"  {settings.private_folder}")
    if _ask("Type yes to go ahead. Anything else changes nothing: ") != "yes":
        _say("Nothing was restored.")
        return 1
    restored = restore_backup(path, databases, stores, settings.private_folder)
    _say(f"Restored {restored.prices:,} prices, and added {restored.files:,} files.")
    if restored.skipped:
        _say(
            f"Left out {restored.skipped:,} old copies of prices, from a database that wasn't in"
            " use for them."
        )
    return 0


def _show_backups_with(settings: Settings, source: str) -> None:
    """Deleting a source leaves its backups, which the source's terms can cover too."""
    try:
        folder = backup_folder(os.environ, settings.private_folder)
        holding, unreadable = backups_with(folder, source)
    except (SettingsError, BackupError, OSError) as error:
        _say(f"Backups weren't checked, and may still hold prices from {source}. {error}")
        return
    if holding:
        _say(f"These backups still hold data from {source}. Delete them yourself if it has to go:")
        for path in holding:
            _say(f"  {path}")
        _say("If that folder syncs online, empty its trash there too.")
    else:
        _say(f"No backup in {folder} holds anything from {source}.")
    if unreadable:
        _say("These can't be read, so they may hold some:")
        for path in unreadable:
            _say(f"  {path}")


def _delete(databases: Databases, store: OriginalStore, settings: Settings, source: str) -> int:
    found = holdings(databases, store, source)
    if found.empty:
        places = " or ".join(held.place for held in found.databases)
        _say(f"Nothing from {source} is stored here or in the {places} database.")
        _show_backups_with(settings, source)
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
    _say("Other sources, simulation results, backups and any other database aren't touched.")
    _say("It can't be undone.")
    if _ask(f"Type {source} to delete it. Anything else changes nothing: ") != source:
        _say("Nothing was deleted.")
        return 1
    delete_source(databases, store, source)
    delete_reports(os.environ, source)
    _say(f"Deleted everything from {source}, apart from any backups.")
    _show_backups_with(settings, source)
    return 0


def _ask(question: str) -> str:
    try:
        return input(question).strip()
    except EOFError:
        _say("")
        return ""


def _say(line: str) -> None:
    # A name from elsewhere can hold signs that this terminal has no way to show.
    shown = sys.stdout.encoding or "utf-8"
    line = line.encode(shown, "replace").decode(shown)
    sys.stdout.write(f"{line}\n")


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
