"""A made-up source, for trying the engine without an account or a connection.

It answers from `prices.csv`, which holds three days of SYNTHETIC prices for SPY and a few of its
options. They're set near 100 so that nobody takes them for real ones.
"""

import csv
from collections.abc import Iterable, Iterator, Mapping
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from functools import cache
from importlib import resources
from typing import ClassVar, Self

from trade_engine.instruments import Instrument, Option, Share, parse_id
from trade_engine.originals import Original
from trade_engine.price_source import Offers, PriceSource
from trade_engine.prices import Price, PriceError, PriceKind

_HEADING = [
    "# SYNTHETIC: made-up prices, not from any market",
    "instrument,starts_at,open,high,low,close,volume,average,trades",
]
_OPTION_HEADING = ["# SYNTHETIC: made-up options, not from any market", "option"]


class SampleSource(PriceSource):
    name: ClassVar[str] = "sample"
    offers: ClassVar[Offers] = Offers(
        instruments=frozenset({Share, Option}), kinds=frozenset({PriceKind.TRADE})
    )

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls()

    def list_instruments(self) -> Iterable[Instrument]:
        return [instrument for instrument in _instruments() if not isinstance(instrument, Option)]

    def available(self, now: datetime) -> tuple[datetime, datetime]:
        times = [_starts_at(line.split(",")[1]) for line in _lines()]
        return min(times), max(times) + timedelta(minutes=1)

    def list_options(self, share: Share, expiry: date) -> Iterator[Original]:
        found = [
            instrument.id
            for instrument in _instruments()
            if isinstance(instrument, Option)
            and (instrument.underlying, instrument.expiry) == (share, expiry)
        ]
        yield Original(
            source=self.name,
            request=f"options on {share.id} expiring {expiry}",
            received_at=datetime.now(UTC),
            body="\n".join([*_OPTION_HEADING, *found, ""]).encode(),
        )

    @staticmethod
    def read_options(original: Original) -> Iterable[Option]:
        try:
            lines = original.body.decode().splitlines()
            if lines[:2] != _OPTION_HEADING:
                raise PriceError("This isn't a list of options from the sample source.")
            options = [parse_id(name) for name in lines[2:]]
        except UnicodeDecodeError as error:
            raise PriceError("The sample source gave a list that can't be read.") from error
        return [option for option in options if isinstance(option, Option)]

    def _fetch(self, instrument: Instrument, start: datetime, end: datetime) -> Iterator[Original]:
        found = [
            line
            for line in _lines()
            if _name(line) == instrument.id and start <= _starts_at(line.split(",")[1]) < end
        ]
        yield Original(
            source=self.name,
            request=f"{instrument.id} from {start.isoformat()} to {end.isoformat()}",
            received_at=datetime.now(UTC),
            body="\n".join([*_HEADING, *found, ""]).encode(),
        )

    @staticmethod
    def read(original: Original) -> Iterable[Price]:
        try:
            lines = original.body.decode().splitlines()
            if lines[:2] == _OPTION_HEADING:
                return []
            if lines[:2] != _HEADING:
                raise PriceError("This isn't a response from the sample source.")
            return [_price(original.source, row) for row in csv.reader(lines[2:], strict=True)]
        except PriceError:
            raise
        except (ValueError, InvalidOperation, csv.Error) as error:
            raise PriceError(f"The sample source gave a row that can't be read. {error}") from error


def _price(source: str, row: list[str]) -> Price:
    name, starts, first, high, low, last, volume, average, trades = row
    starts_at = _starts_at(starts)
    return Price(
        instrument=parse_id(name),
        source=source,
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + timedelta(minutes=1),
        open=Decimal(first),
        high=Decimal(high),
        low=Decimal(low),
        close=Decimal(last),
        volume=Decimal(volume),
        average=Decimal(average),
        trades=int(trades),
    )


def _starts_at(text: str) -> datetime:
    return datetime.fromisoformat(text)


def _name(line: str) -> str:
    return line.partition(",")[0]


@cache
def _lines() -> tuple[str, ...]:
    text = resources.files(__name__).joinpath("prices.csv").read_text(encoding="utf-8")
    return tuple(text.splitlines()[len(_HEADING) :])


@cache
def _instruments() -> tuple[Instrument, ...]:
    return tuple(parse_id(name) for name in dict.fromkeys(map(_name, _lines())))
