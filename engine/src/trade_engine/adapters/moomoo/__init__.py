"""moomoo, for live US share and option prices from its online service.

The owner approves this in a browser with permission to read prices and nothing else. `sign_in.py`
refuses any permission that could reach an account or an order. See https://open.moomoo.com/api
"""

from collections.abc import Callable, Generator, Mapping, Sequence
from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, ClassVar, Self

from trade_engine.adapters.moomoo.codes import to_code
from trade_engine.adapters.moomoo.connection import Address, Connection
from trade_engine.adapters.moomoo.sign_in import SignIn, sign_in
from trade_engine.instruments import Instrument
from trade_engine.live import LiveError, LiveSource, Quote
from trade_engine.sign_ins import sign_in_file

# Trades reported late, or at an average or earlier price, say nothing about the price now.
_NOT_CURRENT = {"REJECT", "TYPE_14", "TYPE_18", "TYPE_24", "TYPE_27", "TYPE_30"}
# US prices never need more than four decimals.
_PRICE_STEP = Decimal("0.0001")


class MoomooLive(LiveSource):
    name: ClassVar[str] = "moomoo"

    def __init__(self, saved: SignIn, address: Address | None = None) -> None:
        self._sign_in = saved
        self._address = address or Address()

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls(SignIn.load(sign_in_file(env, cls.name)))

    @classmethod
    def sign_in(cls, env: Mapping[str, str], say: Callable[[str], None]) -> None:
        sign_in(sign_in_file(env, cls.name), say)

    def watch(self, instruments: Sequence[Instrument]) -> Generator[Quote]:
        quotes = {to_code(instrument): Quote(instrument=instrument) for instrument in instruments}
        with closing(Connection(self._sign_in, self._address)) as connection:
            for push in connection.pushes(list(quotes)):
                try:
                    before = quotes.get(push["symbol"])
                    after = before and _updated(before, push["type"], push["data"])
                except (KeyError, TypeError, ValueError, InvalidOperation, OSError) as error:
                    raise LiveError("moomoo sent a price that can't be read.") from error
                if after and after != before:
                    quotes[push["symbol"]] = after
                    yield after


def _updated(quote: Quote, kind: str, data: Mapping[str, Any]) -> Quote:
    match kind:
        case "ORDER_BOOK":
            bid, bid_size = _best(data["bid_list"])
            ask, ask_size = _best(data["ask_list"])
            return replace(quote, bid=bid, bid_size=bid_size, ask=ask, ask_size=ask_size)
        case "TICKER":
            return _with_trades(quote, data["ticker_list"])
        case "QUOTE" if quote.last is None and data.get("last_price"):
            # Only a starting point. Outside normal hours this stays at the day's last price,
            # while the trades carry on.
            at = _time(data["data_time_ms"])
            return replace(quote, last=_price(data["last_price"]), last_at=at)
        case _:
            return quote


def _best(levels: Sequence[Mapping[str, Any]]) -> tuple[Decimal | None, Decimal | None]:
    """The first level is the best one. A side with nobody on it is empty, or has a price of 0."""
    if not levels:
        return None, None
    price = _price(levels[0]["price"])
    return (price, Decimal(levels[0]["volume"])) if price else (None, None)


def _with_trades(quote: Quote, trades: Sequence[Mapping[str, Any]]) -> Quote:
    for trade in trades:
        at = _time(trade["time_ms"])
        # An older trade that arrives late never replaces a newer one.
        if trade.get("type") not in _NOT_CURRENT and (quote.last_at is None or at >= quote.last_at):
            quote = replace(quote, last=_price(trade["price"]), last_at=at)
    return quote


def _price(value: Any) -> Decimal:
    price = Decimal(value)
    if not price.is_finite() or price < 0:
        raise ValueError("not a price")
    return price.quantize(_PRICE_STEP)


def _time(milliseconds: Any) -> datetime:
    return datetime.fromtimestamp(int(milliseconds) / 1000, UTC)
