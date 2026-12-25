"""The option industry's own symbol for a contract, which most providers build on.

`SPY   280121C00750000` is SPY, expiring 21 January 2028, a call, with a strike of 750. The
name is padded to six characters, and the strike is in thousandths.
"""

import re
from datetime import date
from decimal import Decimal

from trade_engine.instruments import InstrumentError, Option, OptionType, Share

_SYMBOL = re.compile(
    r"(?P<root>[A-Z]{1,6}) *(?P<year>[0-9]{2})(?P<month>[0-9]{2})(?P<day>[0-9]{2})"
    r"(?P<type>[CP])(?P<strike>[0-9]{8})"
)
_ADJUSTED = re.compile(r"[A-Z]{1,5}[0-9] *[0-9]{6}[CP][0-9]{8}")
_ROOT = re.compile(r"[A-Z]{1,6}")


def to_option_symbol(option: Option) -> str:
    """Write the full 21-character symbol."""
    share = option.underlying
    # A share class such as BRK.B is written differently in option symbols, so it needs a
    # looked-up name and not a guess.
    if share.market != "US" or not _ROOT.fullmatch(share.symbol):
        raise InstrumentError(f"{share.id} has no standard option symbol here.")
    strike = int(option.strike * 1000)
    return f"{share.symbol:<6}{option.expiry:%y%m%d}{option.type}{strike:08d}"


def is_adjusted(symbol: str) -> bool:
    """Whether a split or merger changed the contract, which adds a digit after the name."""
    return bool(_ADJUSTED.fullmatch(symbol))


def from_option_symbol(symbol: str) -> Option:
    """Read a symbol, with or without the padding after the name.

    The name is taken to be the share's own symbol. That holds for SPY and QQQ, but not for
    share classes or for index options.
    """
    if is_adjusted(symbol):
        raise InstrumentError(
            f"{symbol!r} is a contract changed by a split or merger, which isn't supported."
        )
    found = _SYMBOL.fullmatch(symbol)
    if not found or (" " in symbol and len(symbol) != 21):
        raise InstrumentError(f"{symbol!r} isn't an option symbol, such as SPY280121C00750000.")
    try:
        expiry = date(2000 + int(found["year"]), int(found["month"]), int(found["day"]))
    except ValueError as error:
        raise InstrumentError(f"{symbol!r} has an expiry date that doesn't exist.") from error
    return Option(
        Share(found["root"]), expiry, Decimal(found["strike"]) / 1000, OptionType(found["type"])
    )
