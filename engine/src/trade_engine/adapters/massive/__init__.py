"""Massive, for US share and option prices by the minute.

They come from its free Stocks Basic and Options Basic plans. The formats are at
https://massive.com/docs/rest/stocks/aggregates/custom-bars and
https://massive.com/docs/rest/options/contracts/all-contracts.
"""

import json
from collections.abc import Iterable, Iterator, Mapping
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any, ClassVar, Self
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from trade_engine.adapters.massive.client import SECONDS_APART, Client
from trade_engine.adapters.massive.codes import from_code, to_code
from trade_engine.instruments import Instrument, InstrumentError, Option, OptionType, Share
from trade_engine.option_symbols import is_adjusted
from trade_engine.originals import Original
from trade_engine.price_source import Offers, PriceSource
from trade_engine.prices import Price, PriceError, PriceKind

_MINUTE = timedelta(minutes=1)
_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
_NEW_YORK = ZoneInfo("America/New_York")

# A day's trading ends at 20:00 in New York, and the free plan has it from 20:15. Trading starts
# again at 21:00, but that belongs to the next day.
_DAY_ENDS = time(20, 0)
_DAY_READY = time(20, 15)
# The plan goes back two years to the minute. One day less keeps the first day whole.
_DAYS_BACK = 729

_OPTION_LIST = "/v3/reference/options/contracts"
_OPTION_TYPES = {"call": OptionType.CALL, "put": OptionType.PUT}


class MassiveSource(PriceSource):
    name: ClassVar[str] = "massive"
    offers: ClassVar[Offers] = Offers(
        instruments=frozenset({Share, Option}),
        kinds=frozenset({PriceKind.TRADE}),
        seconds_a_request=SECONDS_APART,
    )

    def __init__(self, client: Client) -> None:
        self._client = client

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls(Client.from_settings(env))

    def available(self, now: datetime) -> tuple[datetime, datetime]:
        local = now.astimezone(_NEW_YORK)
        last = local.date()
        if local.time() < _DAY_READY:
            last -= timedelta(days=1)
        first = local.date() - timedelta(days=_DAYS_BACK)
        return (
            datetime.combine(first, time(), _NEW_YORK).astimezone(UTC),
            datetime.combine(last, _DAY_ENDS, _NEW_YORK).astimezone(UTC),
        )

    def list_instruments(self) -> Iterable[Instrument]:
        return [Share("QQQ"), Share("SPY")]

    def list_options(self, share: Share, expiry: date) -> Iterator[Original]:
        # Without `expired`, a day already past gives an empty list and no error.
        expired = expiry < datetime.now(_NEW_YORK).date()
        return self._pages(
            f"{_OPTION_LIST}?underlying_ticker={to_code(share)}&expiration_date={expiry}"
            f"&expired={str(expired).lower()}&limit=1000"
        )

    @staticmethod
    def read_options(original: Original) -> Iterable[Option]:
        try:
            answer = _parse(original.body)
            if answer["status"] != "OK":
                raise PriceError("Massive's answer says it failed.")
            return [_option(contract) for contract in answer["results"] if _is_standard(contract)]
        except PriceError:
            raise
        except (InstrumentError, LookupError, TypeError, ValueError, AttributeError) as error:
            raise PriceError("Massive gave a list of options that can't be read.") from error

    def _fetch(self, instrument: Instrument, start: datetime, end: datetime) -> Iterator[Original]:
        # Massive includes both ends, so the last one is the start of the last minute wanted.
        first, last = _minute_from(start), _minute_from(end) - _MINUTE
        if first > last:
            return
        yield from self._pages(
            f"/v2/aggs/ticker/{to_code(instrument)}/range/1/minute"
            f"/{_milliseconds(first)}/{_milliseconds(last)}?adjusted=false&sort=asc&limit=50000"
        )

    def _pages(self, first: str) -> Iterator[Original]:
        path: str | None = first
        while path:
            body = self._client.get(path)
            yield Original(source=self.name, request=path, received_at=datetime.now(UTC), body=body)
            path = _next_page(body)

    @staticmethod
    def read(original: Original) -> Iterable[Price]:
        if original.request.startswith(_OPTION_LIST):
            return []
        try:
            answer = _parse(original.body)
            bars = answer.get("results") or []
            # DELAYED is Massive's word for a good answer on a plan without live prices.
            if answer["status"] not in ("OK", "DELAYED"):
                raise PriceError("Massive's answer says it failed.")
            if answer["adjusted"] is not False:
                raise PriceError("Massive gave prices adjusted for splits, which weren't wanted.")
            if answer["resultsCount"] != len(bars):
                raise PriceError("Massive's answer has some prices missing.")
            instrument = from_code(answer["ticker"])
            prices = [_price(original.source, instrument, bar) for bar in bars]
        except PriceError:
            raise
        except (LookupError, TypeError, ValueError, ArithmeticError, AttributeError) as error:
            raise PriceError("Massive gave an answer that can't be read.") from error
        # A minute still under way when the answer came has unfinished figures.
        return [price for price in prices if price.known_at <= original.received_at]


def _price(source: str, instrument: Instrument, bar: Mapping[str, Any]) -> Price:
    starts_at = _EPOCH + timedelta(milliseconds=bar["t"])
    return Price(
        instrument=instrument,
        source=source,
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + _MINUTE,  # Massive gives the start, but it's only known at the end.
        open=Decimal(bar["o"]),
        high=Decimal(bar["h"]),
        low=Decimal(bar["l"]),
        close=Decimal(bar["c"]),
        volume=Decimal(bar["v"]),
        average=Decimal(bar["vw"]) if "vw" in bar else None,
        trades=int(bar["n"]) if "n" in bar else None,
    )


def _is_standard(contract: Mapping[str, Any]) -> bool:
    """A split or merger can leave a contract that delivers something other than 100 shares."""
    return (
        contract["shares_per_contract"] == 100
        and not contract.get("additional_underlyings")
        and not is_adjusted(contract["ticker"].removeprefix("O:"))
    )


def _option(contract: Mapping[str, Any]) -> Option:
    option = from_code(contract["ticker"])
    described = Option(
        Share(contract["underlying_ticker"]),
        date.fromisoformat(contract["expiration_date"]),
        Decimal(contract["strike_price"]),
        _OPTION_TYPES[contract["contract_type"]],
    )
    if option != described:
        raise PriceError("Massive's code for an option doesn't match its own description.")
    return described


def _parse(body: bytes) -> dict[str, Any]:
    answer = json.loads(body, parse_float=Decimal)
    if not isinstance(answer, dict):
        raise PriceError("Massive gave an answer that can't be read.")
    return answer


def _next_page(body: bytes) -> str | None:
    """Only the path is used, so the key can't be sent to another address."""
    try:
        address = _parse(body).get("next_url")
        if not address:
            return None
        parts = urlsplit(address)
    except PriceError:
        raise
    except (ValueError, TypeError, AttributeError, InvalidOperation) as error:
        raise PriceError("Massive gave an answer that can't be read.") from error
    return f"{parts.path}?{parts.query}"


def _minute_from(moment: datetime) -> datetime:
    """The first whole minute at or after `moment`."""
    return _EPOCH - (_EPOCH - moment) // _MINUTE * _MINUTE


def _milliseconds(moment: datetime) -> int:
    return (moment - _EPOCH) // timedelta(milliseconds=1)
