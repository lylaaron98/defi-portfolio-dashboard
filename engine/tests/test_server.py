"""Prices for the app, without a database. Every price here is SYNTHETIC."""

import http.client
import json
import threading
import time
from collections.abc import Callable, Generator, Iterator, Mapping, Sequence
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, ClassVar, Self

import pytest

from trade_engine.instruments import Instrument, Share
from trade_engine.live import LiveError, LiveSource, Quote
from trade_engine.live_feed import LiveFeed
from trade_engine.server import PriceServer
from trade_engine.settings import SettingsError

QQQ, SPY = Share("QQQ"), Share("SPY")
AT = datetime(2028, 1, 4, 15, 0, tzinfo=UTC)


class FakeLive(LiveSource):
    """Sends what the test tells it to."""

    name: ClassVar[str] = "fake"

    def __init__(self) -> None:
        self.opened = self.closed = 0
        self._waiting: list[Quote | LiveError] = []
        self._told = threading.Condition()

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls()

    @classmethod
    def sign_in(cls, env: Mapping[str, str], say: Callable[[str], None]) -> None:
        """Nothing to sign in to."""

    def tell(self, news: Quote | LiveError) -> None:
        with self._told:
            self._waiting.append(news)
            self._told.notify()

    def watch(self, instruments: Sequence[Instrument]) -> Generator[Quote]:
        self.opened += 1
        try:
            while True:
                with self._told:
                    self._told.wait_for(lambda: self._waiting)
                    news = self._waiting.pop(0)
                if isinstance(news, LiveError):
                    raise news
                yield news
        finally:
            self.closed += 1


def quote(price: str, share: Share = QQQ) -> Quote:
    return Quote(instrument=share, last=Decimal(price), last_at=AT, bid=Decimal("99.5"))


def until(ready: Callable[[], bool]) -> None:
    deadline = time.monotonic() + 5
    while not ready():
        assert time.monotonic() < deadline, "It never happened."
        time.sleep(0.01)


@contextmanager
def running(env: Mapping[str, str], live: LiveSource | None = None) -> Iterator[PriceServer]:
    with PriceServer(env, port=0) as server:
        if live:
            server.feed = LiveFeed(lambda: live, [QQQ, SPY])
        thread = threading.Thread(target=server.serve_forever, args=(0.01,))
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


def get(
    server: PriceServer, path: str, host: str = "localhost"
) -> tuple[int, dict[str, Any], http.client.HTTPMessage]:
    with closing(http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)) as client:
        client.request("GET", path, headers={"Host": host})
        answer = client.getresponse()
        return answer.status, json.loads(answer.read()), answer.headers


def events(answer: http.client.HTTPResponse) -> Iterator[tuple[str, dict[str, Any]]]:
    while line := answer.readline():
        name = line.decode().removeprefix("event: ").strip()
        content = json.loads(answer.readline().decode().removeprefix("data: "))
        assert answer.readline() == b"\n"
        if name != "quiet":
            yield name, content


@contextmanager
def watching(server: PriceServer) -> Iterator[Iterator[tuple[str, dict[str, Any]]]]:
    with closing(http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)) as client:
        client.request("GET", "/live")
        with closing(client.getresponse()) as answer:
            yield events(answer)


def test_it_only_listens_on_this_computer() -> None:
    with running({}) as server:
        assert server.server_address[0] == "127.0.0.1"


@pytest.mark.parametrize("host", ["prices.example.com", "192.168.1.5:8765", ""])
def test_a_page_using_another_name_gets_nothing(host: str) -> None:
    with running({}) as server:
        for path in ("/chart?symbol=QQQ&range=1d", "/candles?symbol=QQQ&size=1", "/live"):
            assert get(server, path, host)[0] == 403


def test_other_websites_are_not_given_permission_to_read_it() -> None:
    with running({}) as server:
        headers = get(server, "/chart?symbol=QQQ&range=1d")[2]
    assert "Access-Control-Allow-Origin" not in headers
    assert headers["Cache-Control"] == "no-store"


@pytest.mark.parametrize("asked", ["symbol=QQQ", "symbol=QQQ&range=9y", "symbol=X&range=1d", ""])
def test_an_unknown_chart_is_refused(asked: str) -> None:
    with running({}) as server:
        assert get(server, f"/chart?{asked}")[0] == 400


@pytest.mark.parametrize(
    "asked", ["symbol=QQQ", "symbol=QQQ&size=7", "symbol=X&size=1", "symbol=QQQ&size=1&before=soon"]
)
def test_unknown_candles_are_refused(asked: str) -> None:
    with running({}) as server:
        assert get(server, f"/candles?{asked}")[0] == 400


def test_a_database_problem_is_explained_without_its_address() -> None:
    env = {
        "PRICE_SOURCE": "sample",
        "POSTGRES_USER": "someone",
        "POSTGRES_PASSWORD": "not-a-real-one",
        "POSTGRES_DB": "nowhere",
        "POSTGRES_PORT": "1",
    }
    with running(env) as server:
        status, content, _ = get(server, "/chart?symbol=QQQ&range=1d")
    assert status == 503
    assert content == {"problem": "Can't read from the local database. Check that it's running."}


def test_live_prices_arrive_as_they_change() -> None:
    live = FakeLive()
    with running({}, live) as server, watching(server) as seen:
        live.tell(quote("100.25"))
        assert next(seen) == (
            "quote",
            {"symbol": "QQQ", "last": 100.25, "lastAt": AT.timestamp(), "bid": 99.5, "ask": None},
        )
        live.tell(quote("100.50"))
        assert next(seen)[1]["last"] == 100.5


def test_a_second_page_shares_the_connection_and_starts_with_the_latest() -> None:
    live = FakeLive()
    with running({}, live) as server, watching(server) as first:
        live.tell(quote("100"))
        live.tell(quote("200", SPY))
        assert [next(first)[1]["last"], next(first)[1]["last"]] == [100, 200]
        with watching(server) as second:
            assert {next(second)[1]["symbol"], next(second)[1]["symbol"]} == {"QQQ", "SPY"}
    assert live.opened == 1


def test_the_reason_is_sent_when_live_prices_stop_and_the_next_page_tries_again() -> None:
    live = FakeLive()
    with running({}, live) as server:
        with watching(server) as seen:
            live.tell(quote("100"))
            next(seen)
            live.tell(LiveError("The program was closed."))
            assert list(seen) == [("stopped", {"problem": "The program was closed."})]
        with watching(server) as seen:
            live.tell(quote("101"))
            # The old price isn't sent again.
            assert next(seen)[1]["last"] == 101
    assert live.opened == 2


def test_it_says_when_live_prices_are_not_set_up() -> None:
    with running({}) as server, watching(server) as seen:
        name, content = next(seen)
    assert name == "off"
    assert "LIVE_SOURCE" in content["problem"]


def test_the_connection_closes_after_the_last_page_leaves() -> None:
    live = FakeLive()
    feed = LiveFeed(lambda: live, [QQQ])
    page = feed.follow(0.01)
    assert next(page) is None
    page.close()
    live.tell(quote("100"))
    until(lambda: live.closed == 1)


def test_the_port_setting_is_checked() -> None:
    with pytest.raises(SettingsError, match="ENGINE_PORT"):
        PriceServer({"ENGINE_PORT": "many"})
