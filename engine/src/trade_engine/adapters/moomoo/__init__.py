"""moomoo, for live US share and option prices.

moomoo's own program, OpenD, runs on this computer and is signed in to the owner's account. This
adapter asks OpenD for prices. OpenD can also trade, so `connection.py` holds the short list of
messages the engine is able to send, and none of them touch an account or an order.
"""

from collections.abc import Generator, Iterator, Mapping, Sequence
from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, ClassVar, Self

from trade_engine.adapters.moomoo.codes import to_code
from trade_engine.adapters.moomoo.connection import Connection, Push
from trade_engine.instruments import Instrument, Option
from trade_engine.live import LiveError, LiveSource, Quote
from trade_engine.settings import SettingsError

PORT = "MOOMOO_PORT"
_USUAL_PORT = 11111

_US_MARKET = 11
_ORDER_BOOK, _TRADES = 2, 4
_ALL_HOURS = 3
_NO_LIVE_RIGHTS = {1, 5}
_CONNECTION_CHANGED, _RIGHTS_CHANGED = 3, 4
# Trades reported late, or at an average or earlier price, say nothing about the price now.
_NOT_CURRENT = {14, 18, 24, 27, 30}
# Prices arrive as binary fractions, and US prices never need more than four decimals.
_PRICE_STEP = Decimal("0.0001")


class MoomooLive(LiveSource):
    name: ClassVar[str] = "moomoo"

    def __init__(self, port: int = _USUAL_PORT) -> None:
        self._port = port

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        text = env.get(PORT) or str(_USUAL_PORT)
        if not (text.isascii() and text.isdigit() and 0 < int(text) < 65536):
            raise SettingsError(f"{PORT} in .env needs a port number, such as {_USUAL_PORT}.")
        return cls(int(text))

    def watch(self, instruments: Sequence[Instrument]) -> Generator[Quote]:
        quotes = {to_code(instrument): Quote(instrument=instrument) for instrument in instruments}
        with closing(Connection(self._port)) as connection:
            for request in _subscriptions(quotes):
                connection.subscribe(request)
            for push, content in connection.pushes():
                if push is Push.NOTICE:
                    _check_notice(content, quotes)
                    continue
                try:
                    code = content["security"]["code"]
                    if code not in quotes:
                        continue
                    before = quotes[code]
                    after = (
                        _with_book(before, content)
                        if push is Push.ORDER_BOOK
                        else (_with_trades(before, content))
                    )
                except (KeyError, TypeError, ValueError, InvalidOperation) as error:
                    raise LiveError("OpenD sent a price that can't be read.") from error
                if after != before:
                    quotes[code] = after
                    yield after


def _subscriptions(quotes: Mapping[str, Quote]) -> Iterator[dict[str, Any]]:
    shares = [code for code, quote in quotes.items() if not isinstance(quote.instrument, Option)]
    options = [code for code, quote in quotes.items() if isinstance(quote.instrument, Option)]
    for codes, hours in ((shares, {"session": _ALL_HOURS}), (options, {})):
        if codes:
            yield {
                "securityList": [{"market": _US_MARKET, "code": code} for code in codes],
                "subTypeList": [_ORDER_BOOK, _TRADES],
                "isSubOrUnSub": True,
                "isRegOrUnRegPush": True,
                "isFirstPush": True,
                **hours,
            }


def _with_book(quote: Quote, content: Mapping[str, Any]) -> Quote:
    bid, bid_size = _best(content.get("orderBookBidList"))
    ask, ask_size = _best(content.get("orderBookAskList"))
    return replace(quote, bid=bid, bid_size=bid_size, ask=ask, ask_size=ask_size)


def _best(levels: Sequence[Mapping[str, Any]] | None) -> tuple[Decimal | None, Decimal | None]:
    """The first level is the best one. A side with nobody on it is empty, or has a price of 0."""
    if not levels:
        return None, None
    price = _price(levels[0]["price"])
    return (price, Decimal(levels[0]["volume"])) if price else (None, None)


def _with_trades(quote: Quote, content: Mapping[str, Any]) -> Quote:
    for trade in content.get("tickerList", []):
        if trade.get("type") in _NOT_CURRENT:
            continue
        at = datetime.fromtimestamp(float(trade["timestamp"]), UTC)
        # Trades can be sent again after OpenD reconnects, so an older one never replaces a newer.
        if quote.last_at is None or at >= quote.last_at:
            quote = replace(quote, last=_price(trade["price"]), last_at=at)
    return quote


def _price(value: Any) -> Decimal:
    price = Decimal(value)
    if not price.is_finite() or price < 0:
        raise ValueError("not a price")
    return price.quantize(_PRICE_STEP)


def _check_notice(content: Mapping[str, Any], quotes: Mapping[str, Quote]) -> None:
    if content.get("type") == _CONNECTION_CHANGED:
        if not content.get("connectStatus", {}).get("qotLogined", True):
            raise LiveError("OpenD lost its connection to moomoo. Check it's signed in.")
    elif content.get("type") == _RIGHTS_CHANGED:
        rights = content.get("qotRight", {})
        kinds = {isinstance(quote.instrument, Option) for quote in quotes.values()}
        fields = {"usOptionQotRight" if option else "usQotRight" for option in kinds}
        if any(rights.get(field) in _NO_LIVE_RIGHTS for field in fields):
            raise LiveError(
                "OpenD no longer has live prices. The moomoo app on another device may have taken"
                " them, since only one device gets them at a time."
            )
