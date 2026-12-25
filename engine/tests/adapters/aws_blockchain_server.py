"""A stand-in for AWS's public blockchain data on this computer, with SYNTHETIC trades.

Each day is one Parquet file laid out like the real ones, with a trade in each pool every few
minutes and other records among them. ETH costs about 100 and BTC about 1,000.
"""

import hashlib
import io
import re
import threading
from collections.abc import Callable
from datetime import UTC, date, datetime, time, timedelta
from functools import cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from math import isqrt
from urllib.parse import parse_qs, urlsplit

import pyarrow as pa
import pyarrow.parquet as pq

from trade_engine.adapters.aws_blockchain import AwsBlockchainSource
from trade_engine.adapters.aws_blockchain.client import Client
from trade_engine.instruments import Pool

USDC_ETH = Pool(1, "0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640")
USDC_ETH_DEAR = Pool(1, "0x8ad599c3a0ff1de082011efddc58f1908eb6e6d8")
ETH_USDT = Pool(1, "0x11b815efb8f581194ae79006d24e0d814b7697f6")
BTC_USDC = Pool(1, "0x99ac8ca7087fa4a2a1fb6357269965a2014abc35")
SIMPLE_USDC = Pool(1, "0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc")
SIMPLE_USDT = Pool(1, "0x0d4a11d5eeaac28ec3f61d100daf4d40471f1852")
STEP = 37
"""How many minutes from one trade to the next."""
_QUIET = (date(2026, 1, 3), date(2026, 1, 4))
_PATH = re.compile(r"/v1\.0/eth/logs/date=(\d{4}-\d{2}-\d{2})/part-0\.snappy\.parquet")

type Row = tuple[str, int, int, datetime, str]
"""The contract, block, place in the block, time in UTC without a zone, and the data."""


def data(*numbers: int) -> str:
    return "0x" + b"".join(number.to_bytes(32, "big", signed=True) for number in numbers).hex()


def trade(pool: Pool, price: float, coins: float, *, bought: bool = True) -> str:
    """One trade's data. Whoever bought the coin paid the pool dollars, and the fee on top."""
    fee = 0.0005 if pool in (USDC_ETH, ETH_USDT) else 0.003
    decimals = 8 if pool == BTC_USDC else 18
    coin = round(coins * 10**decimals)
    dollars = round(coins * price * 10**6)
    if bought:
        coin, dollars = -coin, round(dollars / (1 - fee))
    else:
        coin, dollars = round(coin / (1 - fee)), -dollars
    dollars_first = pool in (USDC_ETH, USDC_ETH_DEAR)
    each = price * 10**6 / 10**decimals
    root = isqrt(round((1 / each if dollars_first else each) * 2**192))
    return data(*((dollars, coin) if dollars_first else (coin, dollars)), root, 10**18, 5)


def simple_trade(pool: Pool, price: int, coins: int) -> tuple[str, str]:
    """What a v2 pool with 1,000 coins held after a trade, and the trade. Below zero is a sale.

    Before it, one coin was worth `price`.
    """
    coin, dollars = 1000 * 10**18, 1000 * price * 10**6
    if coins > 0:
        out = coins * 10**18
        paid = dollars * out * 1000 // ((coin - out) * 997) + 1
        went_in, came_out, after = (0, paid), (out, 0), (coin - out, dollars + paid)
    else:
        sold = -coins * 10**18
        got = dollars * sold * 997 // (coin * 1000 + sold * 997)
        went_in, came_out, after = (sold, 0), (0, got), (coin + sold, dollars - got)
    order = -1 if pool == SIMPLE_USDC else 1
    return data(*after[::order]), data(*went_in[::order], *came_out[::order])


def rows(day: date) -> list[Row]:
    start = datetime.combine(day, time())
    first_block = (day - date(2020, 1, 1)).days * 7200
    found: list[Row] = []
    for block in range(7200):
        at = start + timedelta(seconds=12 * block)
        minute = int(at.replace(tzinfo=UTC).timestamp()) // 60
        # Something else on Ethereum, so that every block has a record.
        found.append(("0x" + "ab" * 20, first_block + block, 0, at, data(1)))
        if at.second != 24 or minute % STEP or day in _QUIET:
            continue
        for place, pool in enumerate((USDC_ETH, USDC_ETH_DEAR, ETH_USDT, BTC_USDC), 1):
            price = (1000 if pool == BTC_USDC else 100) + minute % 7
            found.append((pool.address, first_block + block, place, at, trade(pool, price, 2)))
            # Money going into the pool isn't a trade.
            found.append((pool.address, first_block + block, place + 10, at, data(1, 2, 3, 4)))
        for place, pool in ((20, SIMPLE_USDC), (30, SIMPLE_USDT)):
            held, swap = simple_trade(pool, 100 + minute % 7, 2 if minute % 2 else -2)
            found.append((pool.address, first_block + block, place, at, held))
            found.append((pool.address, first_block + block, place + 1, at, swap))
            # Money going in: what the pool holds, then what was added.
            found.append((pool.address, first_block + block, place + 2, at, held))
            found.append((pool.address, first_block + block, place + 3, at, data(1, 2)))
    return found


def parquet(records: list[Row]) -> bytes:
    """Shuffled between and inside parts, as the real files are."""
    mixed = records[1::2] + records[::2]
    address, block, place, at, content = zip(*mixed, strict=True)
    table = pa.table(
        {
            "address": pa.array(address),
            "topics": pa.array([["0x"]] * len(mixed)),
            "data": pa.array(content),
            "log_index": pa.array(place, pa.int64()),
            "block_number": pa.array(block, pa.int64()),
            "block_timestamp": pa.array(at, pa.timestamp("ns")),
        }
    )
    file = io.BytesIO()
    pq.write_table(
        table, file, row_group_size=3000, use_deprecated_int96_timestamps=True, compression="snappy"
    )
    return file.getvalue()


@cache
def usual(day: date) -> bytes:
    return parquet(rows(day))


class SyntheticBlockchain:
    """`make` gives a day's file, or None if it isn't out. `change` can swap the answer to a
    request, given its number from 1 and its path."""

    def __init__(
        self,
        make: Callable[[date], bytes | None] = usual,
        change: Callable[[int, str], tuple[int, bytes] | None] = lambda *_: None,
    ) -> None:
        self.paths: list[str] = []
        self.waits: list[float] = []
        self._make = make
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                outer.paths.append(self.path)
                changed = change(len(outer.paths), self.path)
                code, body = outer.answer(self) if changed is None else changed
                self.send_response(code)
                if code == 302:
                    self.send_header("Location", f"{outer.address}/elsewhere")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_: object) -> None:
                pass

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.address = f"http://127.0.0.1:{self._server.server_port}"
        threading.Thread(target=self._server.serve_forever, daemon=True).start()

    def source(self, days: int = 30) -> AwsBlockchainSource:
        return AwsBlockchainSource(Client(self.address, wait=self.waits.append), days)

    @property
    def lists(self) -> list[str]:
        """The days whose files were looked for, in order."""
        return [path[-11:-1] for path in map(_unquoted, self.paths) if "prefix=" in path]

    def answer(self, request: BaseHTTPRequestHandler) -> tuple[int, bytes]:
        address = urlsplit(request.path)
        if address.path == "/":
            [prefix] = parse_qs(address.query)["prefix"]
            day = date.fromisoformat(prefix.rstrip("/")[-10:])
            body = self._make(day) if day < datetime.now(UTC).date() else None
            return 200, listing(prefix, body)
        match = _PATH.fullmatch(address.path)
        body = self._make(date.fromisoformat(match[1])) if match else None
        if body is None:
            return 404, b"NoSuchKey"
        if request.headers["If-Match"] != version(body):
            return 412, b"PreconditionFailed"
        start, _, end = request.headers["Range"].removeprefix("bytes=").partition("-")
        return 206, body[int(start) : int(end) + 1]


def version(body: bytes) -> str:
    return f'"{hashlib.md5(body, usedforsecurity=False).hexdigest()}"'


def listing(prefix: str, body: bytes | None) -> bytes:
    file = ""
    if body is not None:
        tag = version(body).replace('"', "&quot;")
        file = (
            f"<Contents><Key>{prefix}part-0.snappy.parquet</Key><ETag>{tag}</ETag>"
            f"<Size>{len(body)}</Size></Contents>"
        )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
        f"<IsTruncated>false</IsTruncated>{file}</ListBucketResult>"
    ).encode()


def _unquoted(path: str) -> str:
    return path.replace("%2F", "/").replace("%3D", "=")
