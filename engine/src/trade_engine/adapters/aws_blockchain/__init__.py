"""Trades in Uniswap's pools, from the copy of Ethereum's records that AWS publishes.

Every trade on Ethereum leaves a public record that never changes. AWS publishes each day's
early the next morning, under a licence that lets anyone keep and use them, with no account:
https://registry.opendata.aws/aws-public-blockchain/

A day's file has every record on Ethereum, over a gigabyte. About 240 MB of it is fetched to find a
few thousand trades. Keeping that much for each day would fill the disk, so the original that's kept
is the chosen pool's own records, each exactly as published, with the name and version of the file.
"""

import json
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, localcontext
from itertools import groupby
from typing import Any, ClassVar, Self

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from trade_engine.adapters.aws_blockchain.client import Client, RemoteFile
from trade_engine.instruments import Instrument, InstrumentError, Option, Pool, Share, Token
from trade_engine.originals import Original
from trade_engine.pools import PoolDetails
from trade_engine.price_source import Offers, PriceSource, SourceError
from trade_engine.prices import Price, PriceError, PriceKind
from trade_engine.settings import SettingsError

POOL_DAYS = "POOL_DAYS"
_USUAL_DAYS = 30

_NAME = "aws_blockchain"
_MINUTE = timedelta(minutes=1)
_DAY = timedelta(days=1)

# A day's file comes out just before 04:00 UTC on the next day. This leaves it some time.
_READY_AFTER = timedelta(hours=6)
# Uniswap v3's first day. None of these pools is older.
_FIRST_DAY = date(2021, 5, 5)
# Ethereum adds a block every 12 seconds, stamped with the time it was due. The minute's last one
# can reach everyone else a few seconds after the minute ends, so its price isn't known until then.
_BLOCK = timedelta(seconds=12)

_ETHEREUM = 1
_USDC = Token(_ETHEREUM, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48")
_USDT = Token(_ETHEREUM, "0xdac17f958d2ee523a2206206994597c13d831ec7")
# ETH and BTC in the form that pools can hold.
_WETH = Token(_ETHEREUM, "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2")
_WBTC = Token(_ETHEREUM, "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599")
_NAMES = {_USDC: "USDC", _USDT: "USDT", _WETH: "ETH", _WBTC: "WBTC"}
_DECIMALS = {_USDC: 6, _USDT: 6, _WETH: 18, _WBTC: 8}


def _pool(address: str, base: Token, quote: Token, fee: str) -> PoolDetails:
    return PoolDetails(
        pool=Pool(_ETHEREUM, address),
        source=_NAME,
        base=base,
        base_name=_NAMES[base],
        quote=quote,
        quote_name=_NAMES[quote],
        exchange="Uniswap v3",
        type="concentrated liquidity",
        fee=Decimal(fee),
    )


# The tokens and fee of each were checked against the record Uniswap left when it made the pool,
# on 4 and 5 May 2021. They can't change afterwards.
_POOLS = {
    details.pool: details
    for details in (
        _pool("0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640", _WETH, _USDC, "0.0005"),
        _pool("0x8ad599c3a0ff1de082011efddc58f1908eb6e6d8", _WETH, _USDC, "0.003"),
        _pool("0x11b815efb8f581194ae79006d24e0d814b7697f6", _WETH, _USDT, "0.0005"),
        _pool("0x99ac8ca7087fa4a2a1fb6357269965a2014abc35", _WBTC, _USDC, "0.003"),
    )
}

_COLUMNS = ["address", "block_number", "log_index", "block_timestamp", "data"]
# A trade's record is five numbers of 32 bytes: both amounts, the new price, the liquidity and the
# tick. No other record from these pools has five, so the column that names each kind, which would
# triple the download, isn't needed.
_WORDS = 5
_WORD = 64
_TRADE_LENGTH = len("0x") + _WORDS * _WORD

_STEP = Decimal("0.00000001")

type _Record = tuple[int, int, int, str]
"""The block, its place in it, the block's time in seconds and the trade itself."""


@dataclass(frozen=True, slots=True)
class _Day:
    day: date
    files: tuple[RemoteFile, ...]
    received_at: datetime
    records: Mapping[Pool, list[_Record]]


class AwsBlockchainSource(PriceSource):
    name: ClassVar[str] = _NAME
    offers: ClassVar[Offers] = Offers(
        instruments=frozenset({Pool}), kinds=frozenset({PriceKind.TRADE}), megabytes_a_day=240
    )
    credit: ClassVar[str] = "Ethereum's own records, published by AWS Public Blockchain Data"

    def __init__(self, client: Client, days: int = _USUAL_DAYS) -> None:
        self._client = client
        self._days = days
        # One day's file has every pool in it, so the others don't fetch it again.
        self._latest: _Day | None = None

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        text = env.get(POOL_DAYS) or str(_USUAL_DAYS)
        if not (text.isascii() and text.isdigit() and 1 <= int(text) <= 5000):
            raise SettingsError(f"{POOL_DAYS} in .env has to be a whole number from 1 to 5000.")
        return cls(Client(), int(text))

    def list_instruments(self) -> Iterable[Instrument]:
        return list(_POOLS)

    @classmethod
    def describe_pools(cls) -> Iterable[PoolDetails]:
        return list(_POOLS.values())

    def available(self, now: datetime) -> tuple[datetime, datetime]:
        end = (now.astimezone(UTC) - _READY_AFTER).date()
        return _midnight(max(end - self._days * _DAY, _FIRST_DAY)), _midnight(end)

    def list_options(self, share: Share, expiry: date) -> Iterator[Original]:
        raise SourceError("AWS's public blockchain data has no share options.")

    @staticmethod
    def read_options(original: Original) -> Iterable[Option]:
        raise PriceError("AWS's public blockchain data has no share options.")

    def _fetch(self, instrument: Instrument, start: datetime, end: datetime) -> Iterator[Original]:
        if not isinstance(instrument, Pool) or instrument not in _POOLS:
            raise InstrumentError(f"{self.name} isn't set up for {instrument.id}.")
        start, end = start.astimezone(UTC), end.astimezone(UTC)
        while start < end:
            day = start.date()
            until = min(_midnight(day) + _DAY, end)
            if self._latest is None or self._latest.day != day:
                self._latest = self._read_day(day)
            yield self._original(instrument, self._latest, start, until)
            start = until

    def _read_day(self, day: date) -> _Day:
        """Fetch the columns the engine needs and pick out the trades in every chosen pool."""
        files = tuple(self._client.files(day))
        if not files:
            raise SourceError(f"The records for {day} aren't published yet.")
        wanted = pa.array([pool.address for pool in _POOLS])
        records: dict[Pool, list[_Record]] = {pool: [] for pool in _POOLS}
        blocks: set[int] = set()
        times: list[int] = []
        try:
            for file in files:
                parts = pq.ParquetFile(self._client.open(file), pre_buffer=False)
                for number in range(parts.num_row_groups):
                    table = parts.read_row_group(number, columns=_COLUMNS)
                    blocks.update(pc.unique(table["block_number"]).to_pylist())
                    # The whole seconds since 1970. The file's own times have no zone, and are UTC.
                    seconds = table["block_timestamp"].cast(pa.timestamp("s")).cast(pa.int64())
                    times += pc.min_max(seconds).as_py().values()
                    table = table.set_column(
                        table.schema.get_field_index("block_timestamp"), "seconds", seconds
                    )
                    is_wanted = pc.is_in(table["address"], wanted)
                    is_trade = pc.equal(pc.utf8_length(table["data"]), _TRADE_LENGTH)
                    for row in table.filter(pc.and_(is_wanted, is_trade)).to_pylist():
                        records[Pool(_ETHEREUM, row["address"])].append(
                            (row["block_number"], row["log_index"], row["seconds"], row["data"])
                        )
        except SourceError:
            raise
        except (pa.ArrowException, KeyError, TypeError, ValueError, OSError) as error:
            raise SourceError(f"The records for {day} can't be read.") from error
        _check_whole(day, blocks, times)
        for found in records.values():
            found.sort()
        return _Day(day, files, datetime.now(UTC), records)

    def _original(self, pool: Pool, day: _Day, start: datetime, end: datetime) -> Original:
        content = {
            "files": [[file.key, file.version] for file in day.files],
            "pool": pool.address,
            "columns": ["block_number", "log_index", "block_timestamp", "data"],
            "trades": day.records[pool],
        }
        return Original(
            source=self.name,
            request=f"trades in {pool.id} from {start.isoformat()} to {end.isoformat()}",
            received_at=day.received_at,
            body=json.dumps(content, separators=(",", ":")).encode(),
        )

    @staticmethod
    def read(original: Original) -> Iterable[Price]:
        try:
            content = json.loads(original.body)
            words = original.request.split(" ")
            details = _POOLS[Pool(_ETHEREUM, content["pool"])]
            if words[:4] != ["trades", "in", details.pool.id, "from"] or words[5] != "to":
                raise PriceError("These aren't the trades that the engine asked for.")
            start, end = datetime.fromisoformat(words[4]), datetime.fromisoformat(words[6])
            swaps = list(_swaps(details, content["trades"], start, end))
        except PriceError:
            raise
        except (ValueError, LookupError, TypeError, ArithmeticError) as error:
            raise PriceError("A pool's trades can't be read.") from error
        prices = [
            _price(original.source, details, minute, list(found))
            for minute, found in groupby(swaps, lambda swap: swap.minute)
        ]
        return [price for price in prices if price.known_at <= original.received_at]


@dataclass(frozen=True, slots=True)
class _Swap:
    minute: datetime
    base: Decimal
    """How much changed hands, and so is `quote`. One of them includes the fee."""
    quote: Decimal
    base_came_in: bool
    price: Decimal
    """The pool's own price straight after the trade, without its fee."""


def _swaps(
    details: PoolDetails, trades: Iterable[Any], start: datetime, end: datetime
) -> Iterator[_Swap]:
    # A pool keeps its tokens in the order of their addresses.
    base_first = details.base.address < details.quote.address
    before = (-1, -1)
    for block, place, seconds, data in trades:
        if not (isinstance(data, str) and len(data) == _TRADE_LENGTH and data.startswith("0x")):
            raise PriceError("A trade's record isn't as long as it should be.")
        if (block, place) <= before:
            raise PriceError("A trade is there twice, or out of order.")
        before = block, place
        numbers = bytes.fromhex(data[2:])
        first, second = (
            int.from_bytes(numbers[at : at + 32], "big", signed=True) for at in (0, 32)
        )
        root = int.from_bytes(numbers[64:96], "big")
        moment = datetime.fromtimestamp(seconds, UTC)
        # Dust can round to nothing on one side, which leaves no price to speak of.
        if not first or not second or not start <= moment < end:
            continue
        if (first > 0) == (second > 0) or not root:
            raise PriceError("A trade's two amounts don't go in opposite directions.")
        base, quote = (first, second) if base_first else (second, first)
        decimals = _DECIMALS[details.base], _DECIMALS[details.quote]
        with localcontext(prec=60):
            price = Decimal(root) ** 2 / Decimal(2) ** 192
            price = (price if base_first else 1 / price).scaleb(decimals[0] - decimals[1])
            yield _Swap(
                minute=moment.replace(second=0),
                base=Decimal(abs(base)).scaleb(-decimals[0]),
                quote=Decimal(abs(quote)).scaleb(-decimals[1]),
                base_came_in=base > 0,
                price=price.quantize(_STEP),
            )


def _price(source: str, details: PoolDetails, minute: datetime, swaps: list[_Swap]) -> Price:
    kept = 1 - details.fee
    prices = [swap.price for swap in swaps]
    with localcontext(prec=60):
        # The fee is taken from what comes in. Without it, the average belongs with the prices.
        base = sum((s.base * (kept if s.base_came_in else 1) for s in swaps), Decimal(0))
        quote = sum((s.quote * (1 if s.base_came_in else kept) for s in swaps), Decimal(0))
        average = (quote / base).quantize(_STEP)
        volume = sum((swap.base for swap in swaps), Decimal(0))
    return Price(
        instrument=details.pool,
        source=source,
        kind=PriceKind.TRADE,
        starts_at=minute,
        known_at=minute + _MINUTE + _BLOCK,
        open=prices[0],
        high=max(prices),
        low=min(prices),
        close=prices[-1],
        volume=volume,
        average=average,
        trades=len(swaps),
    )


def _check_whole(day: date, blocks: set[int], times: list[int]) -> None:
    """Refuse a file that's still being written, or has a hole in it."""
    start = int(_midnight(day).timestamp())
    end = start + int(_DAY.total_seconds())
    slack = 600  # Ethereum adds a block every 12 seconds, so this is already a long wait.
    if not (
        times
        and start <= min(times) < start + slack
        and end - slack <= max(times) < end
        # A block with no records at all is rare.
        and len(blocks) >= 0.98 * (max(blocks) - min(blocks) + 1)
    ):
        raise SourceError(f"The records for {day} aren't all there yet.")


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time(), UTC)
