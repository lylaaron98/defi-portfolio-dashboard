"""One name for everything the engine can price.

Providers each have their own code for the same thing. Inside the engine an instrument is
described by what it is, never by a provider's code. Two descriptions of the same instrument
are always equal, and `id` gives the one text form to store.

Prices are not part of this. Which exchange or provider a price came from belongs to the price.
"""

import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from enum import StrEnum

_SHARE_SYMBOL = re.compile(r"[A-Z][A-Z0-9]{0,9}(\.[A-Z]{1,2})?")
_MARKET = re.compile(r"[A-Z]{2}")
_CURRENCY = re.compile(r"[A-Z0-9]{2,20}")
_ADDRESS = re.compile(r"0x[0-9a-f]{40}")
_POOL_KEY = re.compile(r"0x([0-9a-f]{40}|[0-9a-f]{64})")
_CHAIN = re.compile(r"[1-9][0-9]{0,17}")

# The option industry's symbols hold a strike as five digits and three decimals.
_STRIKE_STEP = Decimal("0.001")
_STRIKE_LIMIT = Decimal(100_000)


class InstrumentError(ValueError):
    """An instrument, or a code for one, isn't valid."""


class OptionType(StrEnum):
    CALL = "C"
    PUT = "P"


@dataclass(frozen=True, slots=True)
class Share:
    """A share or fund, such as SPY. `market` is the country it's listed in."""

    symbol: str
    market: str = "US"

    def __post_init__(self) -> None:
        _require(_SHARE_SYMBOL, self.symbol, "share symbol")
        _require(_MARKET, self.market, "market")

    @property
    def id(self) -> str:
        return f"share:{self.market}:{self.symbol}"


@dataclass(frozen=True, slots=True)
class Option:
    """One option contract on a share, with standard terms.

    Contracts changed by a split or merger can deliver something other than 100 shares, so
    they need more than these four facts and aren't supported.
    """

    underlying: Share
    expiry: date
    strike: Decimal
    type: OptionType

    def __post_init__(self) -> None:
        # A datetime is also a date in Python, but it never equals one.
        if isinstance(self.expiry, datetime):
            raise InstrumentError("An option's expiry is a date, without a time.")
        if not 2000 <= self.expiry.year <= 2099:
            raise InstrumentError(f"Expiry {self.expiry} is outside 2000 to 2099.")
        if not self.strike.is_finite() or not 0 < self.strike < _STRIKE_LIMIT:
            raise InstrumentError(f"Strike {self.strike} must be above 0 and below 100000.")
        if self.strike % _STRIKE_STEP != 0:
            raise InstrumentError(f"Strike {self.strike} has more than three decimals.")

    @property
    def id(self) -> str:
        share = self.underlying
        strike = f"{self.strike.normalize():f}"
        return f"option:{share.market}:{share.symbol}:{self.expiry}:{self.type}:{strike}"


@dataclass(frozen=True, slots=True)
class CryptoPair:
    """One currency priced in another on exchanges, such as ETH in USDT."""

    base: str
    quote: str

    def __post_init__(self) -> None:
        _require(_CURRENCY, self.base, "currency")
        _require(_CURRENCY, self.quote, "currency")
        if self.base == self.quote:
            raise InstrumentError(f"A pair needs two currencies, not {self.base} twice.")

    @property
    def id(self) -> str:
        return f"pair:{self.base}:{self.quote}"


@dataclass(frozen=True, slots=True)
class Coin:
    """A blockchain's own currency, such as ETH on Ethereum. It has no contract address."""

    chain_id: int

    def __post_init__(self) -> None:
        _require_chain(self.chain_id)

    @property
    def id(self) -> str:
        return f"coin:{self.chain_id}"


@dataclass(frozen=True, slots=True)
class Token:
    """A token, named by its blockchain and contract address and never by its symbol.

    `chain_id` is the number Ethereum-style blockchains give themselves, such as 1 for
    Ethereum. Upper and lower case in an address mean the same thing, so it's kept in lower.
    """

    chain_id: int
    address: str

    def __post_init__(self) -> None:
        _require_chain(self.chain_id)
        object.__setattr__(self, "address", self.address.lower())
        _require(_ADDRESS, self.address, "token address")

    @property
    def id(self) -> str:
        return f"token:{self.chain_id}:{self.address}"


@dataclass(frozen=True, slots=True)
class Pool:
    """A liquidity pool, named by its blockchain and address.

    Some newer pools share one contract and have a longer key of their own, so `address`
    takes either form.
    """

    chain_id: int
    address: str

    def __post_init__(self) -> None:
        _require_chain(self.chain_id)
        object.__setattr__(self, "address", self.address.lower())
        _require(_POOL_KEY, self.address, "pool address")

    @property
    def id(self) -> str:
        return f"pool:{self.chain_id}:{self.address}"


type Instrument = Share | Option | CryptoPair | Coin | Token | Pool


def parse_id(text: str) -> Instrument:
    """Turn a stored `id` back into its instrument. Only the exact stored form is accepted."""
    instrument = _parse_parts(text)
    if instrument.id != text:
        raise InstrumentError(f"{text!r} should be written {instrument.id!r}.")
    return instrument


def _parse_parts(text: str) -> Instrument:
    match text.split(":"):
        case ["share", market, symbol]:
            return Share(symbol, market)
        case ["option", market, symbol, expiry, option_type, strike]:
            try:
                return Option(
                    Share(symbol, market),
                    date.fromisoformat(expiry),
                    Decimal(strike),
                    OptionType(option_type),
                )
            except InstrumentError:
                raise
            except (ValueError, InvalidOperation) as error:
                raise InstrumentError(f"{text!r} isn't a valid option id.") from error
        case ["pair", base, quote]:
            return CryptoPair(base, quote)
        case ["coin", chain]:
            return Coin(_parse_chain(chain))
        case ["token", chain, address]:
            return Token(_parse_chain(chain), address)
        case ["pool", chain, address]:
            return Pool(_parse_chain(chain), address)
        case _:
            raise InstrumentError(f"{text!r} isn't an instrument id.")


def _parse_chain(text: str) -> int:
    _require(_CHAIN, text, "blockchain number")
    return int(text)


def _require(pattern: re.Pattern[str], value: str, what: str) -> None:
    if not pattern.fullmatch(value):
        raise InstrumentError(f"{value!r} isn't a valid {what}.")


def _require_chain(chain_id: int) -> None:
    _require(_CHAIN, str(chain_id), "blockchain number")
