"""Gives the app stored and live prices, on this computer only.

It answers eleven addresses, and only the last one can change anything:

- `/chart?symbol=QQQ&range=1d` gives stored prices as JSON.
- `/candles?symbol=QQQ&size=5&before=1767796200` gives a stretch of candles as JSON, or the
  latest stretch without `before`.
- `/live` stays open and sends each live price as it changes.
- `/news` gives stored news, what's due and how the collector is doing, as JSON.
- `/news/live` stays open and says when there's something new to ask `/news` for.
- `/pools` gives what each liquidity pool charges and its latest days, as JSON.
- `/stored` gives what's stored, what's missing from it and what looks odd, as JSON.
- `/results` lists saved results as JSON, and `/result?number=1` gives one with its trades.
- `/exchanges` gives what the owner holds at each exchange that has a key, as JSON.
- `/wallets` gives what the owner's public wallet addresses hold, as JSON. POST adds an address to
  the private folder, and DELETE removes one.

Providers don't allow their prices to be shown to others, so nothing outside this computer can
reach it.
"""

import json
import os
import re
import sqlite3
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from contextlib import closing
from datetime import UTC, datetime, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from time import monotonic
from typing import Any
from urllib.parse import parse_qs, urlsplit

import psycopg

from trade_engine.adapters import (
    EXCHANGES,
    HEADLINE_SOURCES,
    SOURCES,
    WALLETS,
    chosen_source,
    group_source,
    open_live_source,
)
from trade_engine.charts import CANDLES, RANGES, Bar, Candles, Chart, load_candles, load_chart
from trade_engine.database import connect, connect_for, open_databases, place
from trade_engine.exchanges import ExchangeSource, exchanges_content
from trade_engine.groups import GroupFeed
from trade_engine.headlines import HeadlineStore
from trade_engine.instruments import Pool, Share
from trade_engine.live import LiveError, Quote
from trade_engine.live_feed import LiveFeed
from trade_engine.market_hours import MarketHoursError
from trade_engine.news import TOPICS, Kind
from trade_engine.news_status import Status, read_status
from trade_engine.news_store import Speed, latest, speeds
from trade_engine.pools import StoredPool, load_pools
from trade_engine.price_source import SourceError
from trade_engine.result_content import test_content, tests_content
from trade_engine.result_report import check_lines
from trade_engine.result_store import list_tests, load_test, stored_now, trust_in, uses
from trade_engine.settings import SettingsError, load_settings
from trade_engine.simulator import SimulatorError
from trade_engine.stored_content import stored_content, stored_mark
from trade_engine.wallets import (
    WalletError,
    WalletSource,
    add_wallet,
    read_book,
    remove_wallet,
    wallet_content,
)

PORT = "ENGINE_PORT"
_USUAL_PORT = 8765
_HOST = "127.0.0.1"
# A web page elsewhere can point its own name at this computer. The name it used gives it away.
_OWN_NAMES = {_HOST, "localhost"}

SHOWN = {share.symbol: share for share in (Share("QQQ"), Share("SPY"))}

# The app counts live prices as stopped if it hears nothing for a few of these.
QUIET_SECONDS = 5.0

_NUMBER = re.compile(r"[1-9]\d{0,8}", re.ASCII)
# Seconds since 1970, up to the year 2286.
_MOMENT = re.compile(r"[1-9]\d{0,9}", re.ASCII)

_POOL_DAYS = 30
_LONGEST_CHANGE = 2000
_MOST_READ = 100_000

# Going through the latest days takes a few seconds, so it's only done again after a download, or
# after this long.
_STORED_KEPT = 600.0

_NEWS_SHOWN = 100
_HEADLINES_SHOWN = 200
_NEWS_LOOK_EVERY = 0.5
# An open News page asks again and again. The database is only read when the collector has stored
# something, or after this long, so that a hosted one can sleep.
_NEWS_KEPT = 3600.0
_DUE_SOON = timedelta(days=100)


class PriceServer(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows this setting would let two copies share a port.
    allow_reuse_address = os.name != "nt"

    def __init__(self, env: Mapping[str, str], port: int | None = None) -> None:
        self.env = env
        self.feed = LiveFeed(lambda: open_live_source(env), list(SHOWN.values()))
        self.wallet_source: Callable[[], WalletSource] = WALLETS
        self.exchanges: Sequence[type[ExchangeSource]] = EXCHANGES
        self.groups = GroupFeed(lambda: group_source().from_settings(env))
        self.news_lock = threading.Lock()
        self.news_kept: tuple[str | None, float, dict[str, Any]] | None = None
        self.stored_lock = threading.Lock()
        self.stored_kept: tuple[tuple[object, ...], float, dict[str, Any]] | None = None
        super().__init__((_HOST, _port(env) if port is None else port), _Handler)


class _Handler(BaseHTTPRequestHandler):
    server: PriceServer

    def do_GET(self) -> None:
        if not self._from_here():
            return
        address = urlsplit(self.path)
        if address.path == "/chart":
            asked = parse_qs(address.query)
            self._chart(asked.get("symbol", [""])[0], asked.get("range", [""])[0])
        elif address.path == "/candles":
            asked = parse_qs(address.query)
            self._candles(
                asked.get("symbol", [""])[0],
                asked.get("size", [""])[0],
                asked.get("before", [""])[0],
            )
        elif address.path == "/live":
            self._live()
        elif address.path == "/news":
            self._news()
        elif address.path == "/news/live":
            self._news_live()
        elif address.path == "/pools":
            self._pools()
        elif address.path == "/stored":
            self._stored()
        elif address.path == "/results":
            self._results()
        elif address.path == "/result":
            self._result(parse_qs(address.query).get("number", [""])[0])
        elif address.path == "/wallets":
            self._wallets()
        elif address.path == "/exchanges":
            self._json(HTTPStatus.OK, exchanges_content(self.server.env, self.server.exchanges))
        else:
            self._problem(HTTPStatus.NOT_FOUND, "There's nothing at this address.")

    def do_POST(self) -> None:
        self._change_wallets(
            lambda asked: add_wallet(
                load_settings(self.server.env), asked["name"], asked["address"]
            )
        )

    def do_DELETE(self) -> None:
        self._change_wallets(
            lambda asked: remove_wallet(load_settings(self.server.env), asked["address"])
        )

    def _from_here(self) -> bool:
        if urlsplit(f"//{self.headers.get('Host', '')}").hostname in _OWN_NAMES:
            return True
        self._problem(HTTPStatus.FORBIDDEN, "This is only for the owner's computer.")
        return False

    def _wallets(self) -> None:
        try:
            book = read_book(load_settings(self.server.env))
            content = wallet_content(book, self.server.wallet_source())
        except (SettingsError, SourceError) as error:
            self._problem(HTTPStatus.SERVICE_UNAVAILABLE, str(error))
        else:
            self._json(HTTPStatus.OK, content)

    def _change_wallets(self, change: Callable[[Mapping[str, str]], None]) -> None:
        length = self.headers.get("Content-Length", "")
        size = int(length) if length.isascii() and length.isdigit() else None
        # Read even when it's about to be refused. Closing with some of it unread makes Windows drop
        # the connection, and the answer can be lost with it.
        body = self.rfile.read(min(size or 0, _MOST_READ))
        if not self._from_here():
            return
        # A browser says which page is asking. Only the app may, and it asks from its own server.
        # A page also can't send this type without asking first, which is never answered.
        if self.headers.get("Origin") or self.headers.get("Content-Type") != "application/json":
            self._problem(HTTPStatus.FORBIDDEN, "Only the app can change this.")
            return
        if self.path != "/wallets":
            self._problem(HTTPStatus.NOT_FOUND, "There's nothing at this address.")
            return
        if size is None or size > _LONGEST_CHANGE:
            self._problem(HTTPStatus.BAD_REQUEST, "That's too long.")
            return
        try:
            asked = json.loads(body)
            if not (
                isinstance(asked, dict) and all(isinstance(each, str) for each in asked.values())
            ):
                raise TypeError
            change(asked)
        except WalletError as error:
            self._problem(HTTPStatus.BAD_REQUEST, str(error))
        except SettingsError as error:
            self._problem(HTTPStatus.SERVICE_UNAVAILABLE, str(error))
        except (ValueError, TypeError, KeyError):
            self._problem(HTTPStatus.BAD_REQUEST, "That can't be read.")
        else:
            self._json(HTTPStatus.OK, {"saved": True})

    def _chart(self, symbol: str, range_: str) -> None:
        if symbol not in SHOWN or range_ not in RANGES:
            self._problem(HTTPStatus.BAD_REQUEST, "That chart doesn't exist.")
            return

        def read(connection: psycopg.Connection, source: str) -> dict[str, Any] | None:
            chart = load_chart(connection, SHOWN[symbol], source, RANGES[range_])
            return _chart_content(chart) if chart else None

        self._from_prices(symbol, read)

    def _candles(self, symbol: str, size: str, before: str) -> None:
        known = symbol in SHOWN and size in CANDLES
        if not known or (before and not _MOMENT.fullmatch(before)):
            self._problem(HTTPStatus.BAD_REQUEST, "That chart doesn't exist.")
            return

        def read(connection: psycopg.Connection, source: str) -> dict[str, Any] | None:
            until = datetime.fromtimestamp(int(before), UTC) if before else None
            candles = load_candles(connection, SHOWN[symbol], source, CANDLES[size], until)
            if candles is None and before:
                # Nothing older is stored, which is how going back ends.
                candles = Candles(CANDLES[size].minutes, (), more=False)
            return _candles_content(candles) if candles else None

        self._from_prices(symbol, read)

    def _from_prices(
        self, symbol: str, read: Callable[[psycopg.Connection, str], dict[str, Any] | None]
    ) -> None:
        env = self.server.env
        try:
            source = chosen_source(env).name
            with connect(env) as connection:
                content = read(connection, source)
        except psycopg.errors.UndefinedTable:
            problem = f"The {place(env)} database has no tables yet. Run `make migrate` first."
        except psycopg.Error:
            # The error itself can hold the database's address, so it isn't passed on.
            problem = f"Can't read from the {place(env)} database. Check that it's running."
        except SettingsError as error:
            problem = str(error)
        else:
            if content:
                self._json(HTTPStatus.OK, {"source": source, **content})
                return
            problem = (
                f"No {symbol} prices from {source} are stored in the {place(env)} database yet."
                " Run `make download` first."
            )
        self._problem(HTTPStatus.SERVICE_UNAVAILABLE, problem)

    def _news(self) -> None:
        env = self.server.env
        try:
            status = read_status(env)
            self.server.groups.start()
            stored = self._stored_news(status.saved_at if status else None)
            headlines = HeadlineStore(env)
            sites = _headlines_content(headlines)
        except psycopg.errors.UndefinedTable:
            problem = f"The {place(env)} database has no news table yet. Run `make migrate` first."
        except psycopg.Error:
            problem = f"Can't read from the {place(env)} database. Check that it's running."
        except sqlite3.Error:
            problem = "Can't read the headlines in the data folder."
        except SettingsError as error:
            problem = str(error)
        else:
            content = {
                **stored,
                "headlines": sites["headlines"],
                "speeds": stored["speeds"] + sites["speeds"],
                "groups": _groups_content(self.server.groups),
                **_status_content(status, datetime.now(UTC)),
            }
            self._json(HTTPStatus.OK, content)
            return
        self._problem(HTTPStatus.SERVICE_UNAVAILABLE, problem)

    def _pools(self) -> None:
        try:
            with connect_for(self.server.env, {Pool}) as (_, connection):
                connection.read_only = True
                pools = [pool for pool in load_pools(connection, _POOL_DAYS) if pool.days]
        except psycopg.errors.UndefinedTable:
            problem = "The local database has older tables. Run `make migrate` first."
        except psycopg.Error:
            problem = "Can't read from the local database. Check that it's running."
        except SettingsError as error:
            problem = str(error)
        else:
            if pools:
                self._json(HTTPStatus.OK, _pools_content(pools))
                return
            problem = "No pool prices are stored yet. docs/price-sources.md says how to add them."
        self._problem(HTTPStatus.SERVICE_UNAVAILABLE, problem)

    def _stored(self) -> None:
        credits = {name: source.credit for name, source in SOURCES.items()}
        try:
            with open_databases(self.server.env) as databases:
                for _, connection in databases.each:
                    connection.read_only = True
                with self.server.stored_lock:
                    mark, kept = stored_mark(databases), self.server.stored_kept
                    if kept is None or kept[0] != mark or monotonic() - kept[1] > _STORED_KEPT:
                        found = stored_content(databases, credits)
                        kept = self.server.stored_kept = (mark, monotonic(), found)
                content = kept[2]
        except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn):
            problem = "A database in use has older tables. Run `make migrate` first."
        except psycopg.Error:
            problem = "Can't read from a database this needs. Check that each one is running."
        except (SettingsError, MarketHoursError) as error:
            problem = str(error)
        else:
            self._json(HTTPStatus.OK, content)
            return
        self._problem(HTTPStatus.SERVICE_UNAVAILABLE, problem)

    def _results(self) -> None:
        self._from_results(_all_results)

    def _result(self, number: str) -> None:
        if not _NUMBER.fullmatch(number):
            self._problem(HTTPStatus.BAD_REQUEST, "That isn't a result's number.")
            return

        def read(connection: psycopg.Connection) -> dict[str, Any] | None:
            tested = load_test(connection, int(number))
            if not tested:
                return None
            closes = stored_now(self.server.env, connection, tested)
            used = uses(connection, tested[0][0].about)
            trusts = trust_in(connection, [saved for saved, _ in tested])
            return test_content(tested, used, check_lines(tested, closes), trusts)

        self._from_results(read)

    def _from_results(self, read: Callable[[psycopg.Connection], Mapping[str, Any] | None]) -> None:
        env = self.server.env
        try:
            with connect(env) as connection:
                connection.read_only = True
                content = read(connection)
        except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn):
            problem = f"The {place(env)} database has older tables. Run `make migrate` first."
        except psycopg.Error:
            problem = "Can't read from a database this needs. Check that each one is running."
        except (SettingsError, SimulatorError) as error:
            problem = str(error)
        else:
            if content is None:
                self._problem(HTTPStatus.NOT_FOUND, "There's no result with that number.")
            else:
                self._json(HTTPStatus.OK, content)
            return
        self._problem(HTTPStatus.SERVICE_UNAVAILABLE, problem)

    def _stored_news(self, saved_at: str | None) -> dict[str, Any]:
        server = self.server
        with server.news_lock:
            kept = server.news_kept
            if kept is None or kept[0] != saved_at or monotonic() - kept[1] > _NEWS_KEPT:
                with connect(server.env) as connection:
                    content = _news_content(connection)
                kept = server.news_kept = (saved_at, monotonic(), content)
            return kept[2]

    def _live(self) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self._event("quiet", {})
            with closing(self.server.feed.follow(QUIET_SECONDS)) as quotes:
                for quote in quotes:
                    if quote is None:
                        self._event("quiet", {})
                    else:
                        self._event("quote", _quote_content(quote))
        except SettingsError as error:
            self._last_event("off", str(error))
        except LiveError as error:
            self._last_event("stopped", str(error))
        except OSError:
            pass  # The page was closed.

    def _news_live(self) -> None:
        """Says when something new is stored. The page then asks for it the usual way."""
        env = self.server.env
        headlines = HeadlineStore(env)
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        before, said = None, 0.0
        try:
            while True:
                status = read_status(env)
                running = status is not None and status.running(datetime.now(UTC))
                groups = self.server.groups.number
                mark = (status and status.saved_at, running, headlines.newest(), groups)
                if before is None or monotonic() - said > QUIET_SECONDS:
                    self._event("quiet", {})
                    said = monotonic()
                if before is not None and mark != before:
                    self._event("changed", {})
                before = mark
                time.sleep(_NEWS_LOOK_EVERY)
        except (OSError, sqlite3.Error):
            pass  # The page was closed, or it will ask again by itself.

    def _event(self, name: str, content: Mapping[str, Any]) -> None:
        self.wfile.write(f"event: {name}\ndata: {json.dumps(content)}\n\n".encode())
        self.wfile.flush()

    def _last_event(self, name: str, problem: str) -> None:
        try:
            self._event(name, {"problem": problem})
        except OSError:
            pass

    def _problem(self, status: HTTPStatus, problem: str) -> None:
        self._json(status, {"problem": problem})

    def _json(self, status: HTTPStatus, content: Mapping[str, Any]) -> None:
        body = json.dumps(content).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: Any) -> None:
        """Nothing is logged, or every chart would add a line to the terminal."""


def _bars_content(bars: Sequence[Bar]) -> list[list[float]]:
    # Rounding to a binary number is fine here, because these are only drawn.
    return [
        [
            int(bar.starts_at.timestamp()),
            *(float(price) for price in (bar.open, bar.high, bar.low, bar.close)),
        ]
        for bar in bars
    ]


def _candles_content(candles: Candles) -> dict[str, Any]:
    return {
        "minutes": candles.minutes,
        "bars": [
            [*prices, None if bar.volume is None else float(bar.volume)]
            for prices, bar in zip(_bars_content(candles.bars), candles.bars, strict=True)
        ],
        "more": candles.more,
    }


def _chart_content(chart: Chart) -> dict[str, Any]:
    return {
        "minutes": chart.minutes,
        "bars": _bars_content(chart.bars),
        "closes": [
            {"day": close.day.isoformat(), "price": float(close.price)} for close in chart.closes
        ],
    }


def _pools_content(pools: Sequence[StoredPool]) -> dict[str, Any]:
    names = sorted({pool.details.source for pool in pools})
    return {
        "credits": [SOURCES[name].credit or name for name in names if name in SOURCES],
        "pools": [
            {
                "id": pool.details.pool.id,
                "tokens": [pool.details.base_name, pool.details.quote_name],
                "exchange": pool.details.exchange,
                "type": pool.details.type,
                "fee": float(pool.details.fee * 100),
                "first": pool.first.isoformat() if pool.first else None,
                "last": pool.last.isoformat() if pool.last else None,
                "days": [
                    {
                        "day": day.day.isoformat(),
                        "price": float(day.close),
                        "volume": float(day.volume),
                        "trades": day.trades,
                    }
                    for day in pool.days
                ],
            }
            for pool in pools
        ],
    }


def _quote_content(quote: Quote) -> dict[str, Any]:
    assert isinstance(quote.instrument, Share)  # noqa: S101
    return {
        "symbol": quote.instrument.symbol,
        "last": None if quote.last is None else float(quote.last),
        "lastAt": None if quote.last_at is None else quote.last_at.timestamp(),
        "bid": None if quote.bid is None else float(quote.bid),
        "ask": None if quote.ask is None else float(quote.ask),
    }


def _all_results(connection: psycopg.Connection) -> dict[str, Any]:
    found = list_tests(connection)
    return tests_content(found, trust_in(connection, found))


def _news_content(connection: psycopg.Connection) -> dict[str, Any]:
    return {
        "items": [
            {
                "id": f"{seen.item.source}/{seen.item.id}",
                "source": seen.item.source,
                "topic": TOPICS[seen.item.kind],
                "title": seen.item.title,
                "summary": seen.item.summary,
                "link": seen.item.link,
                "publishedAt": seen.item.published_at.isoformat(),
                "seenAt": seen.seen_at.isoformat(),
                "steady": seen.steady,
            }
            for seen in latest(connection, _NEWS_SHOWN)
        ],
        "speeds": _speeds_content(speeds(connection)),
    }


def _speeds_content(found: Sequence[Speed]) -> list[dict[str, Any]]:
    return [
        {
            "source": speed.source,
            "items": speed.items,
            "medianSeconds": speed.median_seconds,
            "slowestSeconds": speed.slowest_seconds,
        }
        for speed in found
    ]


def _headlines_content(store: HeadlineStore) -> dict[str, Any]:
    known = {source.name: source for source in HEADLINE_SOURCES}
    return {
        "headlines": [
            {
                "id": f"{seen.item.source}/{seen.item.id}",
                "publisher": known[seen.item.source].publisher,
                "official": known[seen.item.source].official,
                "title": seen.item.title,
                "link": seen.item.link,
                "publishedAt": seen.item.published_at.isoformat(),
                "seenAt": seen.seen_at.isoformat(),
                "steady": seen.steady,
            }
            for seen in store.latest(_HEADLINES_SHOWN)
            # One that has since been taken out of the engine has no name to show.
            if seen.item.source in known
        ],
        "speeds": _speeds_content(store.speeds()),
    }


def _groups_content(feed: GroupFeed) -> dict[str, Any]:
    return {
        "state": feed.state,
        "problem": feed.problem,
        "names": list(feed.names),
        "lost": sorted(feed.lost),
        "messages": [
            {
                "id": f"{each.group.id}/{each.id}",
                "group": each.group.name,
                "writer": each.writer,
                "text": each.text,
                "link": each.link,
                "page": each.page,
                "pageTitle": each.page_title,
                "sentAt": each.sent_at.isoformat(),
                "seenAt": each.seen_at and each.seen_at.isoformat(),
            }
            for each in feed.latest()
        ],
    }


def _status_content(status: Status | None, now: datetime) -> dict[str, Any]:
    if status is None:
        return {"running": False, "sources": [], "alerts": "off", "events": []}
    return {
        "running": status.running(now),
        "sources": [
            {
                "name": source.name,
                "publisher": source.publisher,
                "checkedAt": source.checked_at,
                "problem": source.problem,
            }
            for source in status.sources
        ],
        "alerts": status.alerts,
        "events": [
            {
                "id": event["id"],
                "title": event["title"],
                "topic": TOPICS[Kind(event["kind"])],
                "at": event["at"],
            }
            for event in status.events
            if now <= datetime.fromisoformat(event["at"]) <= now + _DUE_SOON
        ],
    }


def _port(env: Mapping[str, str]) -> int:
    text = env.get(PORT) or str(_USUAL_PORT)
    if not (text.isascii() and text.isdigit() and 0 < int(text) < 65536):
        raise SettingsError(f"{PORT} needs a port number, such as {_USUAL_PORT}.")
    return int(text)
