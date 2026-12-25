"""Binance's free archive, for past crypto prices by the minute.

It publishes one zip file for each day and each finished month, with a checksum beside it:
https://github.com/binance/binance-public-data. Its terms allow personal research and trading with
your own money, never selling or sharing the prices:
https://github.com/binance/binance-public-data/blob/master/TERMS_AND_CONDITIONS.md
"""

import csv
import io
import re
import zipfile
import zlib
from collections.abc import Iterable, Iterator, Mapping
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import ClassVar, Self

from trade_engine.adapters.binance.client import Client, NotThereError, read_checksum
from trade_engine.instruments import CryptoPair, Instrument, InstrumentError, Option, Share
from trade_engine.originals import Original
from trade_engine.price_source import Offers, PriceSource, SourceError
from trade_engine.prices import Price, PriceError, PriceKind

_MINUTE = timedelta(minutes=1)
_DAY = timedelta(days=1)
_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)

# Its codes run both names together, so they can't be split apart again without a list.
_PAIRS = {f"{coin}USDT": CryptoPair(coin, "USDT") for coin in ("BTC", "ETH")}
_CODES = {pair: code for code, pair in _PAIRS.items()}

# A day's file comes out during the next day. This leaves it plenty of time.
_READY_AFTER = timedelta(hours=12)
_YEARS_BACK = 2

_CHECKSUM = ".CHECKSUM"
# The file, and the part of it that was wanted. It's stored with the file, so reading it again
# always gives the same prices.
_REQUEST = re.compile(
    r"/data/spot/(?:daily|monthly)/klines/[A-Z0-9]+/1m/"
    r"(?P<name>(?P<code>[A-Z0-9]+)-1m-(?P<month>\d{4}-\d{2})(?P<day>-\d{2})?)\.zip"
    r" from (?P<start>\S+) to (?P<end>\S+)"
)
_COLUMNS = 12
_BIGGEST = 100_000_000

# Times are in thousandths of a second up to 2024, and in millionths from 1 January 2025. No date
# in either form could be mistaken for one in the other for thousands of years.
_FIRST_IN_MILLIONTHS = 10**14

_AVERAGE_STEP = Decimal("0.00000001")


class BinanceSource(PriceSource):
    name: ClassVar[str] = "binance"
    offers: ClassVar[Offers] = Offers(
        instruments=frozenset({CryptoPair}), kinds=frozenset({PriceKind.TRADE})
    )

    def __init__(self, client: Client) -> None:
        self._client = client

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls(Client())

    def list_instruments(self) -> Iterable[Instrument]:
        return list(_CODES)

    def available(self, now: datetime) -> tuple[datetime, datetime]:
        """Two years, from the start of a month so that whole months come as one file."""
        end = _midnight((now.astimezone(UTC) - _READY_AFTER).date())
        return end.replace(year=end.year - _YEARS_BACK, day=1), end

    def list_options(self, share: Share, expiry: date) -> Iterator[Original]:
        raise SourceError("Binance's archive has no share options.")

    @staticmethod
    def read_options(original: Original) -> Iterable[Option]:
        raise PriceError("Binance's archive has no share options.")

    def _fetch(self, instrument: Instrument, start: datetime, end: datetime) -> Iterator[Original]:
        code = _CODES.get(instrument) if isinstance(instrument, CryptoPair) else None
        if code is None:
            raise InstrumentError(f"{self.name} isn't set up for {instrument.id}.")
        start, end = start.astimezone(UTC), end.astimezone(UTC)
        while start < end:
            month = _midnight(start.date().replace(day=1))
            until = _next_month(month)
            if start == month and until <= end:
                try:
                    yield from self._file(code, f"{start:%Y-%m}", start, until)
                    start = until
                    continue
                except NotThereError:
                    pass  # A month's file comes out a few days into the next one.
            until = min(until, end)
            while start < until:
                tomorrow = min(_midnight(start.date()) + _DAY, until)
                yield from self._file(code, f"{start:%Y-%m-%d}", start, tomorrow)
                start = tomorrow

    def _file(self, code: str, dates: str, start: datetime, end: datetime) -> Iterator[Original]:
        """The checksum, then the file, once it matches."""
        folder = "monthly" if len(dates) == len("2025-01") else "daily"
        path = f"/data/spot/{folder}/klines/{code}/1m/{code}-1m-{dates}.zip"
        body = self._client.get(path + _CHECKSUM)
        checksum = read_checksum(body, path)
        if checksum is None:
            raise SourceError(f"The checksum for {code} {dates} can't be read.")
        yield self._original(path + _CHECKSUM, body)
        body = self._client.get(path, checksum)
        yield self._original(f"{path} from {start.isoformat()} to {end.isoformat()}", body)

    def _original(self, request: str, body: bytes) -> Original:
        return Original(source=self.name, request=request, received_at=datetime.now(UTC), body=body)

    @staticmethod
    def read(original: Original) -> Iterable[Price]:
        if original.request.endswith(_CHECKSUM):
            if read_checksum(original.body, original.request.removesuffix(_CHECKSUM)) is None:
                raise PriceError("Binance gave a checksum that can't be read.")
            return []
        asked = _REQUEST.fullmatch(original.request)
        pair = _PAIRS.get(asked["code"]) if asked else None
        if asked is None or pair is None:
            raise PriceError("This isn't a file from Binance's archive that the engine asked for.")
        try:
            start, end = (datetime.fromisoformat(asked[name]) for name in ("start", "end"))
            covers = _covers(asked["month"], asked["day"])
            rows = csv.reader(io.StringIO(_unzip(original.body, asked["name"])), strict=True)
            prices = [
                price
                for starts_at, price in _prices(original.source, pair, rows, covers)
                if price and start <= starts_at < end
            ]
        except PriceError:
            raise
        except (ValueError, ArithmeticError, csv.Error, OverflowError) as error:
            raise PriceError(f"{asked['name']} from Binance can't be read.") from error
        return [price for price in prices if price.known_at <= original.received_at]


def _unzip(body: bytes, name: str) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            [file] = archive.infolist()
            if file.filename != f"{name}.csv" or file.file_size > _BIGGEST:
                raise PriceError(f"{name}.zip from Binance doesn't hold what it should.")
            return archive.read(file).decode("ascii")
    except PriceError:
        raise
    except (zipfile.BadZipFile, zlib.error, EOFError, ValueError, RuntimeError) as error:
        raise PriceError(f"{name}.zip from Binance can't be opened.") from error


def _prices(
    source: str,
    pair: CryptoPair,
    rows: Iterable[list[str]],
    covers: tuple[datetime, datetime],
) -> Iterator[tuple[datetime, Price | None]]:
    """Every minute in the file, with None for one in which nobody traded.

    The archive fills those in with the price before, which isn't a trade.
    """
    previous = covers[0] - _MINUTE
    for row in rows:
        if len(row) != _COLUMNS:
            raise PriceError(f"A row from Binance has {len(row)} parts, not {_COLUMNS}.")
        starts_at = _minute(row[0], row[6])
        if not previous < starts_at < covers[1]:
            raise PriceError(f"Binance gave {starts_at} out of order, or in the wrong file.")
        previous = starts_at
        trades = int(row[8])
        yield starts_at, _price(source, pair, starts_at, row, trades) if trades else None


def _price(
    source: str, pair: CryptoPair, starts_at: datetime, row: list[str], trades: int
) -> Price:
    volume, spent = _number(row[5]), _number(row[7])
    return Price(
        instrument=pair,
        source=source,
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + _MINUTE,
        open=_number(row[1]),
        high=_number(row[2]),
        low=_number(row[3]),
        close=_number(row[4]),
        volume=volume,
        average=(spent / volume).quantize(_AVERAGE_STEP) if volume else None,
        trades=trades,
    )


def _minute(opened: str, closed: str) -> datetime:
    """When a row's minute began. Its last moment has to agree, or the times were misread."""
    first, last = int(opened), int(closed)
    a_second = 1_000_000 if first >= _FIRST_IN_MILLIONTHS else 1_000
    if last - first != 60 * a_second - 1:
        raise PriceError(f"A row from Binance runs from {opened} to {closed}, not for one minute.")
    return _EPOCH + timedelta(microseconds=first * (1_000_000 // a_second))


def _number(text: str) -> Decimal:
    """Without the zeros that fill every number up to eight decimals."""
    return Decimal(text.rstrip("0").rstrip(".") if "." in text else text)


def _covers(month: str, day: str | None) -> tuple[datetime, datetime]:
    first = _midnight(date.fromisoformat(month + (day or "-01")))
    return first, first + _DAY if day else _next_month(first)


def _next_month(month: datetime) -> datetime:
    return (month + 31 * _DAY).replace(day=1)


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time(), UTC)
