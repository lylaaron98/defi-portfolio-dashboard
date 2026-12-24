"""The moomoo adapter against a stand-in for OpenD. Every price here is SYNTHETIC."""

import hashlib
import json
import socket
import struct
import threading
from collections.abc import Callable, Iterator
from contextlib import closing
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import pytest

from trade_engine.adapters import LIVE_SOURCE, open_live_source
from trade_engine.adapters.moomoo import PORT, MoomooLive
from trade_engine.adapters.moomoo.codes import to_code
from trade_engine.adapters.moomoo.connection import Request
from trade_engine.instruments import CryptoPair, InstrumentError, Option, OptionType, Share
from trade_engine.live import LiveError, Quote
from trade_engine.settings import SettingsError

HEADER = struct.Struct("<2sIBBII20s8s")
START, NOTICE, STILL_HERE, SUBSCRIBE, TRADES, BOOK = 1001, 1003, 1004, 3001, 3011, 3013
SPY = Share("SPY")
CALL = Option(SPY, date(2028, 1, 21), Decimal(100), OptionType.CALL)


def wrap(number: int, content: Any, *, result: int = 0, why: str = "") -> bytes:
    body = json.dumps({"retType": result, "retMsg": why, "s2c": content}).encode()
    digest = hashlib.sha1(body, usedforsecurity=False).digest()
    return HEADER.pack(b"FT", number, 1, 0, 0, len(body), digest, bytes(8)) + body


def book(code: str, bid: Any, ask: Any) -> bytes:
    def side(level: Any) -> list[dict[str, Any]]:
        return [{"price": level[0], "volume": level[1], "orederCount": 1}] if level else []

    return wrap(
        BOOK,
        {
            "security": {"market": 11, "code": code},
            "orderBookBidList": side(bid),
            "orderBookAskList": side(ask),
        },
    )


def trades(code: str, *each: tuple[float, float], kind: int = 1) -> bytes:
    listed = [{"price": price, "timestamp": at, "volume": "5", "type": kind} for price, at in each]
    return wrap(TRADES, {"security": {"market": 11, "code": code}, "tickerList": listed})


class FakeOpenD:
    """Answers one connection: the start, then `answers` after `asks` requests for prices."""

    def __init__(
        self, answers: list[bytes], *, beat: int = 10, asks: int = 1, hang_up: bool = True
    ) -> None:
        self.received: list[tuple[int, dict[str, Any]]] = []
        self._answers, self._beat, self._hang_up = answers, beat, hang_up
        self._asks = asks
        self._server = socket.create_server(("127.0.0.1", 0))
        self.port: int = self._server.getsockname()[1]
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def close(self) -> None:
        self._server.close()
        self._thread.join(5)

    def _asked(self) -> int:
        return [number for number, _ in self.received].count(SUBSCRIBE)

    def _run(self) -> None:
        connection, _ = self._server.accept()
        with connection, connection.makefile("rb") as incoming:
            while head := incoming.read(HEADER.size):
                mark, number, form, _, _, length, digest, _ = HEADER.unpack(head)
                body = incoming.read(length)
                assert (mark, form) == (b"FT", 1)
                assert hashlib.sha1(body, usedforsecurity=False).digest() == digest
                self.received.append((number, json.loads(body)["c2s"]))
                if number == START:
                    connection.sendall(wrap(START, {"keepAliveInterval": self._beat}))
                elif number == SUBSCRIBE and self._asked() == self._asks:
                    # Sent in small pieces, as a real connection might.
                    for answer in self._answers:
                        for at in range(0, len(answer), 50):
                            connection.sendall(answer[at : at + 50])
                    if self._hang_up:
                        return


type Opener = Callable[..., FakeOpenD]


@pytest.fixture
def opend() -> Iterator[Opener]:
    opened: list[FakeOpenD] = []

    def start(*answers: bytes, **options: Any) -> FakeOpenD:
        opened.append(FakeOpenD(list(answers), **options))
        return opened[-1]

    yield start
    for each in opened:
        each.close()


def watch_until_it_stops(server: FakeOpenD, *instruments: Any) -> tuple[list[Quote], str]:
    seen = []
    with pytest.raises(LiveError) as stopped:
        for quote in MoomooLive(server.port).watch(instruments):
            seen.append(quote)
    return seen, str(stopped.value)


def test_a_quote_builds_up_as_prices_arrive(opend: Opener) -> None:
    server = opend(
        wrap(SUBSCRIBE, {}),
        book("SPY", (100.01, "300"), (100.02, 200)),
        trades("SPY", (100.015, 1_800_000_000.25)),
        book("SPY", (100.03, 100), None),
    )
    seen, _ = watch_until_it_stops(server, SPY)
    at = datetime.fromtimestamp(1_800_000_000.25, UTC)
    first = Quote(
        instrument=SPY,
        bid=Decimal("100.01"),
        bid_size=Decimal(300),
        ask=Decimal("100.02"),
        ask_size=Decimal(200),
    )
    assert seen[0] == first
    assert (seen[1].last, seen[1].last_at, seen[1].bid) == (Decimal("100.015"), at, first.bid)
    assert (seen[2].bid, seen[2].ask, seen[2].ask_size) == (Decimal("100.03"), None, None)
    assert seen[2].last == Decimal("100.015")


def test_shares_and_options_are_told_apart(opend: Opener) -> None:
    option = book("SPY280121C100000", (2.5, 10), (2.6, 10))
    server = opend(option, book("SPY", (100, 1), (101, 1)), asks=2)
    seen, _ = watch_until_it_stops(server, SPY, CALL)
    assert [(quote.instrument, quote.bid) for quote in seen] == [
        (CALL, Decimal("2.5")),
        (SPY, Decimal(100)),
    ]


def test_binary_fractions_are_rounded_to_a_real_price(opend: Opener) -> None:
    seen, _ = watch_until_it_stops(opend(book("SPY", (100.10000000000001, 1), (100.2, 1))), SPY)
    assert seen[0].bid == Decimal("100.1")


def test_a_price_of_zero_means_nobody_is_there(opend: Opener) -> None:
    seen, _ = watch_until_it_stops(opend(book("SPY", (0, 0), (100.2, 1))), SPY)
    assert seen[0].bid is None and seen[0].bid_size is None


def test_an_older_or_average_price_trade_never_replaces_the_last(opend: Opener) -> None:
    server = opend(
        trades("SPY", (100, 1_800_000_000), (101, 1_800_000_005)),
        trades("SPY", (99, 1_800_000_001)),
        trades("SPY", (90, 1_800_000_009), kind=24),
    )
    seen, _ = watch_until_it_stops(server, SPY)
    assert [quote.last for quote in seen] == [Decimal(101)]


def test_only_prices_are_ever_asked_for(opend: Opener) -> None:
    server = opend(book("SPY", (1, 1), (2, 1)), asks=2)
    watch_until_it_stops(server, SPY, CALL)
    assert [number for number, _ in server.received] == [START, SUBSCRIBE, SUBSCRIBE]
    shares, options = server.received[1][1], server.received[2][1]
    assert shares["securityList"] == [{"market": 11, "code": "SPY"}]
    assert options["securityList"] == [{"market": 11, "code": "SPY280121C100000"}]
    assert shares["subTypeList"] == options["subTypeList"] == [2, 4]


def test_no_message_can_touch_an_account_or_an_order() -> None:
    # moomoo numbers everything about accounts and orders from 2000 to 2999. This list only grows
    # on purpose, so a new message has to be added here too.
    assert {request.value for request in Request} == {1001, 1004, 3001}


def test_a_refusal_gives_the_reason(opend: Opener) -> None:
    server = opend(wrap(SUBSCRIBE, None, result=-1, why="No right to these prices"))
    _, reason = watch_until_it_stops(server, SPY)
    assert "No right to these prices" in reason


@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (wrap(NOTICE, {"type": 3, "connectStatus": {"qotLogined": False}}), "signed in"),
        (wrap(NOTICE, {"type": 4, "qotRight": {"usQotRight": 1}}), "another device"),
        (wrap(NOTICE, {"type": 4, "qotRight": {"usQotRight": 5}}), "another device"),
        (book("SPY", (-1, 1), None), "can't be read"),
        (trades("SPY", (float("nan"), 1)), "can't be read"),
        (b"HTTP/1.1 400 Bad Request" + bytes(40), "port number"),
        (wrap(BOOK, {}).replace(b"s2c", b"s3c"), "damaged"),
        (b"", "closed the connection"),
    ],
)
def test_it_stops_instead_of_showing_a_doubtful_price(
    opend: Opener, answer: bytes, message: str
) -> None:
    seen, reason = watch_until_it_stops(opend(answer), SPY)
    assert seen == []
    assert message in reason


def test_losing_option_prices_does_not_stop_shares(opend: Opener) -> None:
    notice = wrap(NOTICE, {"type": 4, "qotRight": {"usQotRight": 6, "usOptionQotRight": 5}})
    seen, _ = watch_until_it_stops(opend(notice, book("SPY", (1, 1), (2, 1))), SPY)
    assert len(seen) == 1


def test_silence_stops_it(opend: Opener) -> None:
    server = opend(book("SPY", (1, 1), (2, 1)), beat=1, hang_up=False)
    seen, reason = watch_until_it_stops(server, SPY)
    assert len(seen) == 1
    assert "stopped answering" in reason
    assert STILL_HERE in [number for number, _ in server.received]


def test_stopping_early_closes_the_connection(opend: Opener) -> None:
    server = opend(book("SPY", (1, 1), (2, 1)), hang_up=False)
    with closing(MoomooLive(server.port).watch([SPY])) as quotes:
        next(quotes)
    server.close()
    assert not server._thread.is_alive()


def test_opend_not_running_says_so() -> None:
    with socket.create_server(("127.0.0.1", 0)) as server:
        port = server.getsockname()[1]
    with pytest.raises(LiveError, match="Can't reach OpenD"):
        next(MoomooLive(port).watch([SPY]))


def test_option_codes_have_no_zeros_before_the_strike() -> None:
    assert to_code(CALL) == "SPY280121C100000"
    half = Option(SPY, date(2028, 1, 21), Decimal("7.5"), OptionType.PUT)
    assert to_code(half) == "SPY280121P7500"


def test_what_moomoo_cannot_name_is_refused() -> None:
    for instrument in (CryptoPair("ETH", "USDT"), Share("VOD", market="GB")):
        with pytest.raises(InstrumentError, match="moomoo has no code"):
            to_code(instrument)


def test_settings() -> None:
    assert isinstance(open_live_source({LIVE_SOURCE: "moomoo"}), MoomooLive)
    assert isinstance(open_live_source({LIVE_SOURCE: "moomoo", PORT: ""}), MoomooLive)
    for port in ("0", "65536", "abc", "-1"):
        with pytest.raises(SettingsError, match="port number"):
            open_live_source({LIVE_SOURCE: "moomoo", PORT: port})
    with pytest.raises(SettingsError, match=LIVE_SOURCE):
        open_live_source({})
