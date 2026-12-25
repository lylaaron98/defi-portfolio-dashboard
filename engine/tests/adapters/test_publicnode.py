"""Reading balances from a made-up node. Every address, balance and price is SYNTHETIC."""

import json
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest

from trade_engine.adapters import publicnode
from trade_engine.adapters.publicnode import FEEDS, PRICED_BY, PublicNode
from trade_engine.price_source import SourceError
from trade_engine.wallets import USUAL_TOKENS, Coin, Token

ONE, TWO = "0x" + "a" * 40, "0x" + "b" * 40
SAMPLE = Token("SAMPLE", "0x" + "c" * 40)
TOKENS = {token.name: token for token in USUAL_TOKENS}

# Prices as each contract writes them, with 8 digits after the point.
PRICES = {pair: 1_00000000 for pair in FEEDS} | {
    "ETH / USD": 2000_12345678,
    "BTC / USD": 50000_00000000,
    "WBTC / BTC": 99900000,
    "STETH / USD": 2000_00000000,
}


def words(*numbers: int) -> bytes:
    return b"".join(number.to_bytes(32, signed=number < 0) for number in numbers)


class MadeUpChain:
    """Answers each question the way the real contracts do, or with None when it fails."""

    def __init__(self) -> None:
        self.now = datetime.now(UTC)
        self.priced_at = self.now
        self.prices = dict(PRICES)
        self.ether = {ONE: 1_500000000000000001, TWO: 0}
        self.digits = {token.address.lower(): 18 for token in USUAL_TOKENS}
        self.digits |= {TOKENS[name].address.lower(): 6 for name in ("USDC", "USDT")}
        self.digits |= {TOKENS["WBTC"].address.lower(): 8, SAMPLE.address: 0}
        self.held = {(TOKENS["USDC"].address.lower(), TWO): 12_345678, (SAMPLE.address, ONE): 7}
        self.names = {address.lower(): pair for pair, address in FEEDS.items()}

    def answer(self, contract: str, data: bytes) -> bytes | None:
        asked, rest = data[:4].hex(), data[4:]
        about = "0x" + rest[12:].hex()
        if contract == publicnode.MULTICALL.lower():
            return {
                publicnode.BLOCK_NUMBER: lambda: words(123),
                publicnode.BLOCK_TIME: lambda: words(int(self.now.timestamp())),
                publicnode.ETHER_OF: lambda: words(self.ether[about]),
            }[asked]()
        if contract in self.names:
            pair = self.names[contract]
            at = int(self.priced_at.timestamp())
            return {
                publicnode.DESCRIPTION: lambda: (
                    words(32, len(pair)) + pair.encode().ljust(32, b"\0")
                ),
                publicnode.DECIMALS: lambda: words(8),
                publicnode.LATEST: lambda: words(9, self.prices[pair], at, at, 9),
            }[asked]()
        if asked == publicnode.STETH_IN_WSTETH:
            return words(1_250000000000000000)
        if contract not in self.digits:
            return b""
        if asked == publicnode.DECIMALS:
            return words(self.digits[contract])
        assert asked == publicnode.BALANCE_OF
        return words(self.held.get((contract, about), 0))

    def call(self, asked: dict[str, Any]) -> dict[str, Any]:
        assert asked["method"] == "eth_call"
        [call, block] = asked["params"]
        assert (call["to"], block) == (publicnode.MULTICALL, "latest")
        data = bytes.fromhex(call["data"].removeprefix("0x"))
        assert data[:4].hex() == publicnode.AGGREGATE

        def number(at: int) -> int:
            return int.from_bytes(data[at : at + 32])

        start = 4 + number(4)
        first = start + 32
        answers = []
        for index in range(number(start)):
            at = first + number(first + index * 32)
            inside = at + number(at + 64)
            question = data[inside + 32 : inside + 32 + number(inside)]
            contract = "0x" + data[at + 12 : at + 32].hex()
            answers.append(self.answer(contract, question))

        places, tuples = [], b""
        for answer in answers:
            places.append(len(answers) * 32 + len(tuples))
            body = answer or b""
            padded = body + b"\0" * (-len(body) % 32)
            tuples += words(int(answer is not None), 64, len(body)) + padded
        result = words(32, len(answers), *places) + tuples
        return {"jsonrpc": "2.0", "id": asked["id"], "result": "0x" + result.hex()}


@contextmanager
def node(answer: Callable[[dict[str, Any]], object], status: int = 200) -> Iterator[PublicNode]:
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            assert self.headers["Content-Type"] == "application/json"
            assert self.headers["User-Agent"] == "personal-wallet-reader"
            asked = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            body = json.dumps(answer(asked)).encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: Any) -> None:
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, args=(0.01,))
        thread.start()
        try:
            yield PublicNode(f"http://127.0.0.1:{server.server_port}")
        finally:
            server.shutdown()
            thread.join()


@pytest.fixture
def chain() -> MadeUpChain:
    return MadeUpChain()


def read(chain: MadeUpChain, *extra: Token) -> dict[str, Coin]:
    with node(chain.call) as source:
        held = source.read([ONE, TWO], [*USUAL_TOKENS, *extra])
    assert (held.block, held.at) == (123, chain.now.replace(microsecond=0))
    return {coin.name: coin for coin in held.coins}


def test_every_balance_is_exact_and_from_one_request(chain: MadeUpChain) -> None:
    coins = read(chain, SAMPLE)
    assert coins["ETH"].amounts == [Decimal("1.500000000000000001"), 0]
    assert coins["USDC"].amounts == [0, Decimal("12.345678")]
    assert coins["SAMPLE"].amounts == [Decimal(7), Decimal(0)]


def test_prices_come_from_the_contract_for_that_token(chain: MadeUpChain) -> None:
    coins = read(chain)
    assert coins["ETH"].price == coins["WETH"].price == Decimal("2000.12345678")
    assert coins["WBTC"].price == Decimal("49950")
    assert coins["wstETH"].price == Decimal("2500")
    assert all(coin.price for coin in coins.values())


def test_every_usual_token_has_a_price_contract() -> None:
    assert set(PRICED_BY) == {None} | {token.address.lower() for token in USUAL_TOKENS}
    assert {pair for pairs in PRICED_BY.values() for pair in pairs} == set(FEEDS)


def test_a_token_nobody_prices_has_no_price_even_with_a_known_name(chain: MadeUpChain) -> None:
    coins = read(chain, Token("USDC again", SAMPLE.address))
    assert coins["USDC again"].price is None


@pytest.mark.parametrize(
    "break_it",
    [
        lambda chain: chain.prices.update({"ETH / USD": 0}),
        lambda chain: chain.prices.update({"ETH / USD": -1}),
        lambda chain: chain.names.update({FEEDS["ETH / USD"].lower(): "BTC / USD"}),
        lambda chain: setattr(chain, "priced_at", chain.now - timedelta(hours=27)),
    ],
)
def test_a_price_that_cant_be_trusted_is_no_price(
    chain: MadeUpChain, break_it: Callable[[MadeUpChain], None]
) -> None:
    break_it(chain)
    coins = read(chain)
    assert coins["ETH"].price is None
    assert coins["ETH"].amounts[0] > 1


def test_an_address_that_isnt_a_token_is_named(chain: MadeUpChain) -> None:
    with pytest.raises(SourceError, match="Other doesn't answer like a token"):
        read(chain, Token("Other", "0x" + "d" * 40))


def test_old_balances_arent_shown_as_new(chain: MadeUpChain) -> None:
    chain.now -= timedelta(minutes=11)
    with node(chain.call) as source, pytest.raises(SourceError, match="behind"):
        source.read([ONE], [])


@pytest.mark.parametrize(
    "answer",
    [
        {"error": {"code": -32000, "message": f"about {ONE}"}},
        {"error": {"message": ONE}},
        {"result": "0x"},
        {"result": "0x" + words(32, 2, 64, 1 << 200).hex()},
        {"result": "0x" + words(32, 0).hex()},
        {"result": None},
        [],
        ONE,
    ],
)
def test_an_answer_that_makes_no_sense_is_refused_without_the_address(answer: object) -> None:
    with node(lambda _: answer) as source, pytest.raises(SourceError) as caught:
        source.read([ONE], [])
    assert ONE not in str(caught.value)


def test_a_refusal_says_so() -> None:
    with node(lambda _: {}, status=429) as source, pytest.raises(SourceError, match="429"):
        source.read([ONE], [])
