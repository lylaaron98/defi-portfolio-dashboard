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
from decimal import ROUND_FLOOR, Decimal, localcontext
from itertools import groupby
from math import prod
from typing import Any, ClassVar, Self

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from trade_engine.adapters.aws_blockchain.client import Client, RemoteFile
from trade_engine.instruments import Instrument, InstrumentError, Option, Pool, Share, Token
from trade_engine.originals import Original
from trade_engine.pools import ALL_PRICES, PoolDetails, PoolMinute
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
# Uniswap v3's first day, so every pool here has records from then on.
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


_V2, _V3 = "Uniswap v2", "Uniswap v3"
_TYPES = {_V2: ALL_PRICES, _V3: "concentrated liquidity"}


def _pool(address: str, base: Token, quote: Token, fee: str, exchange: str = _V3) -> PoolDetails:
    return PoolDetails(
        pool=Pool(_ETHEREUM, address),
        source=_NAME,
        base=base,
        base_name=_NAMES[base],
        quote=quote,
        quote_name=_NAMES[quote],
        exchange=exchange,
        type=_TYPES[exchange],
        fee=Decimal(fee),
    )


# The tokens and fee of each v3 pool were checked against the record Uniswap left when it made the
# pool, on 4 and 5 May 2021. They can't change afterwards. Every v2 pool charges 0.3%.
_POOLS = {
    details.pool: details
    for details in (
        _pool("0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640", _WETH, _USDC, "0.0005"),
        _pool("0x8ad599c3a0ff1de082011efddc58f1908eb6e6d8", _WETH, _USDC, "0.003"),
        _pool("0x11b815efb8f581194ae79006d24e0d814b7697f6", _WETH, _USDT, "0.0005"),
        _pool("0x99ac8ca7087fa4a2a1fb6357269965a2014abc35", _WBTC, _USDC, "0.003"),
        _pool("0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc", _WETH, _USDC, "0.003", _V2),
        _pool("0x0d4a11d5eeaac28ec3f61d100daf4d40471f1852", _WETH, _USDT, "0.003", _V2),
    )
}

_COLUMNS = ["address", "block_number", "log_index", "block_timestamp", "data"]
# How many numbers of 32 bytes are in each record that's kept. The column that names each kind would
# triple the download, and these are enough to tell.
# In v3 a trade has five: both amounts, the new price, the liquidity and the tick. Nothing else
# does. In v2 a trade has four: both tokens in, then both out. The record just before it has two,
# which are what the pool holds afterwards. Money put in or taken out also leaves one with two.
_V2_HELD, _V2_TRADE, _V3_TRADE = 2, 4, 5
_WORDS = {_V2: {_V2_HELD, _V2_TRADE}, _V3: {_V3_TRADE}}
_WORD = 64

# Since then Uniswap keeps a sixth of what a v2 pool's fees add. This is the minute of the first
# such payment in Ethereum's records. The vote behind it: https://gov.uniswap.org/t/25881
_V2_SHARED_FROM = datetime(2025, 12, 27, 20, 52, tzinfo=UTC)
_V2_PROVIDERS_KEEP = Decimal(5) / 6
_GROWTH_STEP = Decimal("1e-24")

_STEP = Decimal("0.00000001")

type _Row = tuple[int, int, int, str]
"""The block, its place in it, the block's time in seconds and the trade itself."""


@dataclass(frozen=True, slots=True)
class _Day:
    day: date
    files: tuple[RemoteFile, ...]
    received_at: datetime
    records: Mapping[Pool, list[_Row]]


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
        records: dict[Pool, list[_Row]] = {pool: [] for pool in _POOLS}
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
                    for row in table.filter(is_wanted).to_pylist():
                        pool = Pool(_ETHEREUM, row["address"])
                        if _words(row["data"]) in _WORDS[_POOLS[pool].exchange]:
                            records[pool].append(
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
        details, trades = _open(original)
        try:
            prices = [
                _price(original.source, details, minute, list(found))
                for minute, found in groupby(trades, lambda trade: trade.minute)
            ]
        except PriceError:
            raise
        except (ValueError, LookupError, TypeError, ArithmeticError) as error:
            raise PriceError("A pool's trades can't be read.") from error
        return [price for price in prices if price and price.known_at <= original.received_at]

    @staticmethod
    def read_pools(original: Original) -> Iterable[PoolMinute]:
        details, trades = _open(original)
        if details.type != ALL_PRICES:
            return []
        minutes = [
            _held(original.source, details, minute, list(found))
            for minute, found in groupby(trades, lambda trade: trade.minute)
        ]
        return [
            each for each in minutes if each.starts_at + _MINUTE + _BLOCK <= original.received_at
        ]


@dataclass(frozen=True, slots=True)
class _Record:
    block: int
    place: int
    at: datetime
    numbers: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class _Trade:
    minute: datetime
    base: Decimal
    """How much went into the pool, and so is `quote`. Below zero if it came out. What went in
    includes the fee."""
    quote: Decimal
    price: Decimal
    """The pool's own price straight after the trade, without its fee."""
    held: tuple[Decimal, Decimal] | None = None
    """What the pool then held of each. Only v2's records say."""
    growth: Decimal = Decimal(1)
    """What the fee multiplied each provider's part by, before Uniswap's share."""


def _open(original: Original) -> tuple[PoolDetails, list[_Trade]]:
    """The pool an original is about, and its trades in the time that was asked for."""
    try:
        content = json.loads(original.body)
        words = original.request.split(" ")
        details = _POOLS[Pool(_ETHEREUM, content["pool"])]
        if words[:4] != ["trades", "in", details.pool.id, "from"] or words[5] != "to":
            raise PriceError("These aren't the trades that the engine asked for.")
        start, end = datetime.fromisoformat(words[4]), datetime.fromisoformat(words[6])
        records = _records(content["trades"], _WORDS[details.exchange])
        read = _v2_trades if details.exchange == _V2 else _v3_trades
        return details, [each for each in read(details, records) if start <= each.minute < end]
    except PriceError:
        raise
    except (ValueError, LookupError, TypeError, ArithmeticError) as error:
        raise PriceError("A pool's trades can't be read.") from error


def _words(data: str) -> int:
    """How many numbers a record has, or 0 if it isn't made of whole ones."""
    count, rest = divmod(len(data) - len("0x"), _WORD)
    return 0 if rest else count


def _records(trades: Iterable[Any], lengths: set[int]) -> Iterator[_Record]:
    before = (-1, -1)
    for block, place, seconds, data in trades:
        if not (isinstance(data, str) and data.startswith("0x") and _words(data) in lengths):
            raise PriceError("A trade's record isn't as long as it should be.")
        if (block, place) <= before:
            raise PriceError("A trade is there twice, or out of order.")
        before = block, place
        raw = bytes.fromhex(data[2:])
        # Amounts that can't be below zero are far too small to be mistaken for ones that are.
        numbers = tuple(
            int.from_bytes(raw[at : at + 32], "big", signed=True) for at in range(0, len(raw), 32)
        )
        yield _Record(block, place, datetime.fromtimestamp(seconds, UTC), numbers)


def _in_order(details: PoolDetails, first: int, second: int) -> tuple[Decimal, Decimal]:
    """Two amounts as the pool gives them, as whole coins with the base first."""
    # A pool keeps its tokens in the order of their addresses.
    if details.base.address > details.quote.address:
        first, second = second, first
    return (
        Decimal(first).scaleb(-_DECIMALS[details.base]),
        Decimal(second).scaleb(-_DECIMALS[details.quote]),
    )


def _v3_trades(details: PoolDetails, records: Iterable[_Record]) -> Iterator[_Trade]:
    for record in records:
        first, second, root, *_ = record.numbers
        # Dust can round to nothing on one side, which leaves no price to speak of.
        if not first or not second:
            continue
        if (first > 0) == (second > 0) or root <= 0:
            raise PriceError("A trade's two amounts don't go in opposite directions.")
        with localcontext(prec=60):
            price = Decimal(root) ** 2 / Decimal(2) ** 192
            if details.base.address > details.quote.address:
                price = 1 / price
            price = price.scaleb(_DECIMALS[details.base] - _DECIMALS[details.quote])
            base, quote = _in_order(details, first, second)
            yield _Trade(_minute(record), base, quote, price.quantize(_STEP))


def _v2_trades(details: PoolDetails, records: Iterable[_Record]) -> Iterator[_Trade]:
    last: _Record | None = None
    for record in records:
        if len(record.numbers) == _V2_HELD:
            last = record
            continue
        if last is None or (last.block, last.place) != (record.block, record.place - 1):
            raise PriceError("A trade has no record of what the pool held after it.")
        first_in, second_in, first_out, second_out = record.numbers
        changes = first_in - first_out, second_in - second_out
        after = last.numbers
        before = after[0] - changes[0], after[1] - changes[1]
        if min(*after, *before) <= 0:
            raise PriceError("A pool can't have been empty before or after a trade.")
        with localcontext(prec=60):
            growth = (Decimal(after[0] * after[1]) / (before[0] * before[1])).sqrt()
            if growth < 1:
                raise PriceError("A trade took more out of a pool than its rules allow.")
            base, quote = _in_order(details, *changes)
            held = _in_order(details, *after)
            price = (held[1] / held[0]).quantize(_STEP)
            yield _Trade(_minute(record), base, quote, price, held, growth)


def _minute(record: _Record) -> datetime:
    return record.at.replace(second=0)


def _held(source: str, details: PoolDetails, minute: datetime, trades: list[_Trade]) -> PoolMinute:
    held = trades[-1].held
    assert held is not None  # noqa: S101 - only called for v2, where every trade has it
    keep = _V2_PROVIDERS_KEEP if minute >= _V2_SHARED_FROM else Decimal(1)
    with localcontext(prec=60):
        growth = prod((trade.growth for trade in trades), start=Decimal(1))
        growth = (1 + (growth - 1) * keep).quantize(_GROWTH_STEP, ROUND_FLOOR)
    return PoolMinute(
        pool=details.pool,
        source=source,
        starts_at=minute,
        base_held=held[0],
        quote_held=held[1],
        growth=growth,
    )


def _price(
    source: str, details: PoolDetails, minute: datetime, trades: list[_Trade]
) -> Price | None:
    # In v2 someone can borrow a coin and give it back with its fee, so nothing changes hands.
    trades = [trade for trade in trades if trade.base * trade.quote < 0]
    if not trades:
        return None
    kept = 1 - details.fee
    prices = [trade.price for trade in trades]
    with localcontext(prec=60):
        # The fee is taken from what comes in. Without it, the average belongs with the prices.
        base = sum((abs(t.base) * (kept if t.base > 0 else 1) for t in trades), Decimal(0))
        quote = sum((abs(t.quote) * (kept if t.quote > 0 else 1) for t in trades), Decimal(0))
        average = (quote / base).quantize(_STEP)
        volume = sum((abs(trade.base) for trade in trades), Decimal(0))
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
        trades=len(trades),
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
