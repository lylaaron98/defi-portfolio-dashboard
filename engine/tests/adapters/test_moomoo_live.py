"""The moomoo adapter against a stand-in for its online service. Every price is SYNTHETIC."""

import json
import socket
import threading
from collections.abc import Callable, Iterator
from contextlib import closing
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from websockets.exceptions import ConnectionClosed
from websockets.sync.server import ServerConnection, serve

from trade_engine.adapters import LIVE_SOURCE, open_live_source
from trade_engine.adapters.moomoo import MoomooLive
from trade_engine.adapters.moomoo.codes import to_code
from trade_engine.adapters.moomoo.connection import Address
from trade_engine.adapters.moomoo.sign_in import Access, SignIn
from trade_engine.instruments import CryptoPair, InstrumentError, Option, OptionType, Share
from trade_engine.live import LiveError, Quote
from trade_engine.originals import DATA_DIR
from trade_engine.settings import SettingsError

SPY = Share("SPY")
CALL = Option(SPY, date(2028, 1, 21), Decimal(100), OptionType.CALL)
CALL_CODE = "US.SPY280121C100000"
GRANTED = {"ret_code": 0, "ret_msg": "success", "data": {"code": 0}}


def book(code: str, bid: Any, ask: Any) -> dict[str, Any]:
    def side(level: Any) -> list[dict[str, Any]]:
        return [{"price": level[0], "volume": level[1], "order_count": 1}] if level else []

    data = {"data_time_ms": 1, "bid_list": side(bid), "ask_list": side(ask)}
    return {"timestamp": 1, "type": "ORDER_BOOK", "symbol": code, "data": data}


def trades(code: str, *each: tuple[float, int], kind: str = "NORMAL") -> dict[str, Any]:
    listed = [{"time_ms": at, "price": price, "volume": 5, "type": kind} for price, at in each]
    return {"timestamp": 1, "type": "TICKER", "symbol": code, "data": {"ticker_list": listed}}


def day(code: str, last: float, at: int) -> dict[str, Any]:
    data = {"data_time_ms": at, "last_price": last}
    return {"timestamp": 1, "type": "QUOTE", "symbol": code, "data": data}


class FakeSignIn(SignIn):
    """Gives made-up tokens without contacting anyone."""

    def __init__(self, lasts: float = 7200) -> None:
        super().__init__("made-up-client", "made-up-refresh")
        self.given = 0
        self._lasts = lasts

    def access(self) -> Access:
        self.given += 1
        return Access(f"made-up-{self.given}", self._lasts)


class FakeMoomoo:
    """Answers one connection. `answers` go out once every subscription has been answered."""

    def __init__(
        self,
        *answers: Any,
        replies: dict[str, Any] | None = None,
        sign_in_reply: Any = None,
        hang_up: bool = True,
    ) -> None:
        self.received: list[dict[str, Any]] = []
        self._answers, self._hang_up = answers, hang_up
        self._replies = replies or {}
        self._sign_in_reply = sign_in_reply or {"session_id": "1", "server_time": 1}
        self._server = serve(self._talk, "127.0.0.1", 0)
        port = self._server.socket.getsockname()[1]
        self.url = f"ws://127.0.0.1:{port}/ws"
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def close(self) -> None:
        self._server.shutdown()
        self._thread.join(5)

    def _talk(self, connection: ServerConnection) -> None:
        try:
            for text in connection:
                message = json.loads(text)
                self.received.append(message)
                if message["action"] == "auth":
                    connection.send(json.dumps(self._sign_in_reply))
                elif message["action"] == "refresh":
                    connection.send(json.dumps({"session_id": "1", "server_time": 2}))
                else:
                    connection.send(json.dumps(self._replies.get(message["id"], GRANTED)))
                    if message["id"] == "ticker":
                        for answer in self._answers:
                            connection.send(
                                answer if isinstance(answer, str) else json.dumps(answer)
                            )
                        if self._hang_up:
                            return
        except ConnectionClosed:
            return


type Opener = Callable[..., FakeMoomoo]


@pytest.fixture
def moomoo() -> Iterator[Opener]:
    opened: list[FakeMoomoo] = []

    def start(*answers: Any, **options: Any) -> FakeMoomoo:
        opened.append(FakeMoomoo(*answers, **options))
        return opened[-1]

    yield start
    for each in opened:
        each.close()


def source(server: FakeMoomoo) -> MoomooLive:
    return MoomooLive(FakeSignIn(), Address(url=server.url))


def watch_until_it_stops(server: FakeMoomoo, *instruments: Any) -> tuple[list[Quote], str]:
    seen = []
    with pytest.raises(LiveError) as stopped:
        for quote in source(server).watch(instruments):
            seen.append(quote)
    return seen, str(stopped.value)


def test_a_quote_builds_up_as_prices_arrive(moomoo: Opener) -> None:
    server = moomoo(
        book("US.SPY", (100.01, 300), (100.02, 200)),
        trades("US.SPY", (100.015, 1_800_000_000_250)),
        book("US.SPY", (100.03, 100), None),
    )
    seen, _ = watch_until_it_stops(server, SPY)
    first = Quote(
        instrument=SPY,
        bid=Decimal("100.01"),
        bid_size=Decimal(300),
        ask=Decimal("100.02"),
        ask_size=Decimal(200),
    )
    at = datetime.fromtimestamp(1_800_000_000.25, UTC)
    assert seen[0] == first
    assert (seen[1].last, seen[1].last_at, seen[1].bid) == (Decimal("100.015"), at, first.bid)
    assert (seen[2].bid, seen[2].ask, seen[2].ask_size) == (Decimal("100.03"), None, None)
    assert seen[2].last == Decimal("100.015")


def test_shares_and_options_are_told_apart(moomoo: Opener) -> None:
    server = moomoo(book(CALL_CODE, (2.5, 10), (2.6, 10)), book("US.SPY", (100, 1), (101, 1)))
    seen, _ = watch_until_it_stops(server, SPY, CALL)
    assert [(quote.instrument, quote.bid) for quote in seen] == [
        (CALL, Decimal("2.5")),
        (SPY, Decimal(100)),
    ]


def test_a_price_of_zero_means_nobody_is_there(moomoo: Opener) -> None:
    seen, _ = watch_until_it_stops(moomoo(book("US.SPY", (0, 0), (100.2, 1))), SPY)
    assert seen[0].bid is None and seen[0].bid_size is None


def test_the_days_last_price_is_only_a_starting_point(moomoo: Opener) -> None:
    server = moomoo(
        day("US.SPY", 100, 1_800_000_000_000),
        trades("US.SPY", (101, 1_800_000_005_000)),
        day("US.SPY", 100, 1_800_000_009_000),
    )
    seen, _ = watch_until_it_stops(server, SPY)
    assert [quote.last for quote in seen] == [Decimal(100), Decimal(101)]


def test_an_older_or_average_price_trade_never_replaces_the_last(moomoo: Opener) -> None:
    server = moomoo(
        trades("US.SPY", (100, 1_800_000_000_000), (101, 1_800_000_005_000)),
        trades("US.SPY", (99, 1_800_000_001_000)),
        trades("US.SPY", (90, 1_800_000_009_000), kind="TYPE_24"),
    )
    seen, _ = watch_until_it_stops(server, SPY)
    assert [quote.last for quote in seen] == [Decimal(101)]


def test_messages_about_the_market_or_other_names_are_passed_over(moomoo: Opener) -> None:
    market = {"timestamp": 1, "type": "MARKET_STATE", "data": {"market": "US"}}
    seen, reason = watch_until_it_stops(moomoo(market, book("US.QQQ", (1, 1), (2, 1))), SPY)
    assert seen == []
    assert "lost" in reason


def test_it_signs_in_then_only_subscribes(moomoo: Opener) -> None:
    server = moomoo()
    watch_until_it_stops(server, SPY, CALL)
    codes = ["US.SPY", CALL_CODE]
    assert server.received == [
        {
            "action": "auth",
            "data": {"auth_type": "oauth2", "authorization": "Bearer made-up-1"},
        },
        {"id": "order_book", "action": "subscribe", "order_book": codes},
        {"id": "quote", "action": "subscribe", "quote": codes},
        {"id": "ticker", "action": "subscribe", "ticker": codes},
    ]


@pytest.mark.parametrize(
    "refusal",
    [
        {"ret_code": -9, "ret_msg": "x", "error": {"code": "permission_denied", "message": ""}},
        GRANTED | {"skipped": [{"code": CALL_CODE, "reason": "unsupported"}]},
    ],
)
def test_bids_and_asks_are_essential_but_trades_are_not(
    moomoo: Opener, refusal: dict[str, Any]
) -> None:
    prices = book(CALL_CODE, (2.5, 10), (2.6, 10))
    seen, reason = watch_until_it_stops(moomoo(prices, replies={"order_book": refusal}), CALL)
    assert seen == []
    assert "permission_denied" in reason or CALL_CODE in reason
    seen, _ = watch_until_it_stops(
        moomoo(prices, replies={"ticker": refusal, "quote": refusal}), CALL
    )
    assert len(seen) == 1


def test_too_many_subscriptions_stops_it(moomoo: Opener) -> None:
    full = {"ret_code": -12, "ret_msg": "x", "error": {"message": "Quota exceeded"}}
    _, reason = watch_until_it_stops(moomoo(replies={"ticker": full}), SPY)
    assert "Quota exceeded" in reason


@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (book("US.SPY", (-1, 1), None), "can't be read"),
        (trades("US.SPY", (float("nan"), 1)), "can't be read"),
        ({"type": "TICKER", "symbol": "US.SPY"}, "can't be read"),
        ("not json", "can't be read"),
        ("[]", "can't be read"),
        ({"code": 5003, "msg": "Overloaded"}, "Overloaded"),
    ],
)
def test_it_stops_instead_of_showing_a_doubtful_price(
    moomoo: Opener, answer: Any, message: str
) -> None:
    seen, reason = watch_until_it_stops(moomoo(answer), SPY)
    assert seen == []
    assert message in reason


def test_a_refused_sign_in_gives_the_reason_and_not_the_token(moomoo: Opener) -> None:
    server = moomoo(sign_in_reply={"code": 4002, "msg": "Token expired"})
    _, reason = watch_until_it_stops(server, SPY)
    assert "Token expired" in reason
    assert "made-up" not in reason


def test_the_sign_in_is_renewed_before_it_ends(moomoo: Opener) -> None:
    server = moomoo(hang_up=False)
    saved = FakeSignIn(lasts=0)
    live = MoomooLive(saved, Address(url=server.url, renew_seconds=0.1))
    stop = threading.Timer(2.5, server.close)
    stop.start()
    with pytest.raises(LiveError, match="lost"):
        list(live.watch([SPY]))
    renewed = [each for each in server.received if each["action"] == "refresh"]
    assert renewed[0]["data"]["authorization"] == "Bearer made-up-2"
    assert saved.given == len(renewed) + 1


def test_a_dead_connection_stops_it() -> None:
    """Something that accepts the connection and then never says another word."""
    from websockets.server import ServerProtocol

    with socket.create_server(("127.0.0.1", 0)) as listening:

        def freeze() -> None:
            connection, _ = listening.accept()
            protocol = ServerProtocol()
            said = 0
            with connection:
                while said < 5 and (data := connection.recv(4096)):
                    protocol.receive_data(data)
                    for event in protocol.events_received():
                        if said == 0:
                            protocol.send_response(protocol.accept(event))  # type: ignore[arg-type]
                        else:
                            reply = {"session_id": "1"} if said == 1 else GRANTED
                            protocol.send_text(json.dumps(reply).encode())
                        said += 1
                        connection.sendall(b"".join(protocol.data_to_send()))
                finished.wait(10)

        finished = threading.Event()
        threading.Thread(target=freeze, daemon=True).start()
        url = f"ws://127.0.0.1:{listening.getsockname()[1]}/ws"
        live = MoomooLive(FakeSignIn(), Address(url=url, ping_seconds=0.5))
        with pytest.raises(LiveError, match="lost"):
            list(live.watch([SPY]))
        finished.set()


def test_stopping_early_closes_the_connection(moomoo: Opener) -> None:
    server = moomoo(book("US.SPY", (1, 1), (2, 1)), hang_up=False)
    with closing(source(server).watch([SPY])) as quotes:
        next(quotes)
    server.close()
    assert not server._thread.is_alive()


def test_no_connection_says_so() -> None:
    with socket.create_server(("127.0.0.1", 0)) as server:
        port = server.getsockname()[1]
    live = MoomooLive(FakeSignIn(), Address(url=f"ws://127.0.0.1:{port}/ws"))
    with pytest.raises(LiveError, match="Can't reach moomoo"):
        next(live.watch([SPY]))


def test_codes() -> None:
    assert to_code(Share("BRK.B")) == "US.BRK.B"
    assert to_code(CALL) == CALL_CODE
    half = Option(SPY, date(2028, 1, 21), Decimal("7.5"), OptionType.PUT)
    assert to_code(half) == "US.SPY280121P7500"
    for instrument in (CryptoPair("ETH", "USDT"), Share("VOD", market="GB")):
        with pytest.raises(InstrumentError, match="moomoo has no code"):
            to_code(instrument)


def test_settings(tmp_path: Path) -> None:
    env = {LIVE_SOURCE: "moomoo", DATA_DIR: str(tmp_path)}
    with pytest.raises(SettingsError, match="live-sign-in"):
        open_live_source(env)
    with pytest.raises(SettingsError, match=LIVE_SOURCE):
        open_live_source({})
