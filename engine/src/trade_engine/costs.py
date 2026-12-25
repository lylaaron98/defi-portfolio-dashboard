"""What a trade costs: the broker's and exchanges' fees, and the gap between bid and ask.

The owner's figures are in `costs.toml` in the private folder, and the repository only has made-up
ones. Every amount is in US dollars. A stored price is only the last trade, so unless a real quote
exists, the gap around it is an assumption. Options have two, narrow and wide, because it matters
more for them.
"""

import tomllib
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal
from enum import StrEnum
from typing import Any, Literal, cast

from trade_engine.instruments import CryptoPair, Instrument, Option, Share
from trade_engine.private import private_file
from trade_engine.settings import Settings, SettingsError

ACCOUNT = "account.toml"
COSTS = "costs.toml"
NETWORK = "network.toml"

SHARES_IN_A_CONTRACT = 100
CENT = Decimal("0.01")


class CostError(ValueError):
    """This trade can't be priced, because of how it was asked for."""


class Side(StrEnum):
    BUY = "buy"
    SELL = "sell"


class GapSize(StrEnum):
    """Which assumed gap a test uses."""

    ASSUMED = "assumed"
    """The only one there is for shares and crypto. Options can't be tested with it."""
    NARROW = "narrow"
    WIDE = "wide"


@dataclass(frozen=True, slots=True)
class Account:
    starting_cash: Decimal
    trade_size: Decimal
    """About how much each purchase is for."""
    largest_trade: Decimal
    """The safety gate refuses a purchase above this."""
    daily_loss_limit: Decimal
    """The safety gate stops trading for the day once this much is lost."""


@dataclass(frozen=True, slots=True)
class Gap:
    """The distance from bid to ask: an amount or a percentage of the price, whichever is more."""

    amount: Decimal
    percent: Decimal

    def around(self, price: Decimal) -> Decimal:
        return max(self.amount, price * self.percent / 100)


@dataclass(frozen=True, slots=True)
class NetworkFees:
    """What Ethereum charges for one unit of work, in gwei, which are billionths of an ETH.

    It changes from one minute to the next, so every simulation runs with both.
    """

    low: Decimal
    high: Decimal


type Per = Literal["share", "contract", "order", "dollar"]


@dataclass(frozen=True, slots=True, kw_only=True)
class FeeRule:
    """One line of a price list. A percentage in it is of the trade's value."""

    name: str
    per: Per
    rate: Decimal
    side: Side | None = None
    """None charges it on both."""
    minimum: Decimal = Decimal(0)
    maximum: Decimal | None = None
    maximum_percent: Decimal | None = None
    price_from: Decimal = Decimal(0)
    price_below: Decimal | None = None
    taxed: bool = False

    def amount(self, side: Side, quantity: Decimal, price: Decimal, value: Decimal) -> Decimal:
        if self.side not in (None, side) or price < self.price_from:
            return Decimal(0)
        if self.price_below is not None and price >= self.price_below:
            return Decimal(0)
        units = {"order": Decimal(1), "dollar": value}.get(self.per, quantity)
        amount = self.rate * units
        if self.maximum is not None:
            amount = min(amount, self.maximum)
        if self.maximum_percent is not None:
            amount = min(amount, value * self.maximum_percent / 100)
        # Brokers differ on which wins when a small trade meets both. This is the dearer way.
        return max(amount, self.minimum)


@dataclass(frozen=True, slots=True)
class Fee:
    """One fee on one trade, before the total is rounded."""

    name: str
    amount: Decimal


@dataclass(frozen=True, slots=True, kw_only=True)
class Costs:
    share_fees: tuple[FeeRule, ...]
    option_fees: tuple[FeeRule, ...]
    share_gap: Gap
    narrow_option_gap: Gap
    wide_option_gap: Gap
    tax_percent: Decimal
    crypto_fees: tuple[FeeRule, ...] = ()
    crypto_gap: Gap | None = None
    """None if the owner has no crypto costs, so crypto can't be tested by mistake for free."""

    def gap(self, instrument: Instrument, size: GapSize) -> Gap:
        if isinstance(instrument, Share):
            return self.share_gap
        if isinstance(instrument, CryptoPair):
            if self.crypto_gap is None:
                raise CostError(
                    f"{COSTS} has no crypto costs. Copy the crypto sections from the example."
                )
            return self.crypto_gap
        if not isinstance(instrument, Option):
            raise CostError(_no_costs(instrument))
        match size:
            case GapSize.NARROW:
                return self.narrow_option_gap
            case GapSize.WIDE:
                return self.wide_option_gap
            case GapSize.ASSUMED:
                raise CostError("An option test needs the narrow or the wide gap.")

    def fees(
        self, instrument: Instrument, side: Side, quantity: Decimal, price: Decimal
    ) -> tuple[Fee, ...]:
        """Every fee on one order filled in one go, with any tax last. `price` is for one share."""
        match instrument:
            case Option():
                rules = self.option_fees
            case CryptoPair():
                self.gap(instrument, GapSize.ASSUMED)  # Refuses crypto that has no costs.
                rules = self.crypto_fees
            case _:
                rules = self.share_fees
        value = price * quantity * units(instrument)
        fees: list[Fee] = []
        taxed = Decimal(0)
        for rule in rules:
            if amount := rule.amount(side, quantity, price, value):
                fees.append(Fee(rule.name, amount))
                taxed += amount if rule.taxed else 0
        if tax := taxed * self.tax_percent / 100:
            fees.append(Fee("Tax on fees", tax))
        return tuple(fees)


def units(instrument: Instrument) -> int:
    """How many shares one of these is for. An option's price is for one share."""
    if isinstance(instrument, Option):
        return SHARES_IN_A_CONTRACT
    if isinstance(instrument, Share | CryptoPair):
        return 1
    raise CostError(_no_costs(instrument))


def _no_costs(instrument: Instrument) -> str:
    return f"There are no costs for {instrument.id}, only for shares, options and crypto pairs."


def total(fees: tuple[Fee, ...]) -> Decimal:
    """The whole charge, rounded up to a cent."""
    return sum((fee.amount for fee in fees), Decimal(0)).quantize(CENT, ROUND_CEILING)


def load_account(settings: Settings) -> Account:
    table = _read(settings, ACCOUNT)
    if table.text("currency") != "USD":
        raise SettingsError(f"currency in {ACCOUNT} has to be USD. Every price and fee is in it.")
    account = Account(
        starting_cash=table.above_zero("starting_cash"),
        trade_size=table.above_zero("trade_size"),
        largest_trade=table.above_zero("largest_trade"),
        daily_loss_limit=table.above_zero("daily_loss_limit"),
    )
    table.finish()
    return account


def load_costs(settings: Settings) -> Costs:
    table = _read(settings, COSTS)
    gaps = table.table("gap")
    options = gaps.table("option")
    # Both or neither, so that one can't be forgotten.
    crypto = gaps.has("crypto") or table.has("crypto_fee")
    costs = Costs(
        share_fees=tuple(_fee(row, "share") for row in table.rows("share_fee")),
        option_fees=tuple(_fee(row, "contract") for row in table.rows("option_fee")),
        share_gap=_gap(gaps.table("share")),
        narrow_option_gap=_gap(options.table("narrow")),
        wide_option_gap=_gap(options.table("wide")),
        tax_percent=table.number("tax_percent"),
        crypto_fees=tuple(_fee(row, "order") for row in table.rows("crypto_fee")) if crypto else (),
        crypto_gap=_gap(gaps.table("crypto")) if crypto else None,
    )
    for each in (options, gaps, table):
        each.finish()
    narrow, wide = costs.narrow_option_gap, costs.wide_option_gap
    if narrow.amount > wide.amount or narrow.percent > wide.percent:
        raise SettingsError(f"In {COSTS}, the narrow option gap is wider than the wide one.")
    return costs


def load_network_fees(settings: Settings) -> NetworkFees:
    table = _read(settings, NETWORK)
    fees = NetworkFees(low=table.above_zero("low_gwei"), high=table.above_zero("high_gwei"))
    table.finish()
    if fees.low > fees.high:
        raise SettingsError(f"In {NETWORK}, the low network fee is above the high one.")
    return fees


def _gap(table: "_Table") -> Gap:
    gap = Gap(table.number("amount"), table.number("percent"))
    table.finish()
    return gap


def _fee(table: "_Table", unit: Literal["share", "contract", "order"]) -> FeeRule:
    side = table.choice("side", tuple(Side)) if table.has("side") else None
    fee = FeeRule(
        name=table.text("name"),
        per=cast(Per, table.choice("per", (unit, "order", "dollar"))),
        rate=table.number("rate"),
        side=None if side is None else Side(side),
        minimum=table.optional("minimum") or Decimal(0),
        maximum=table.optional("maximum"),
        maximum_percent=table.optional("maximum_percent"),
        price_from=table.optional("price_from") or Decimal(0),
        price_below=table.optional("price_below"),
        taxed=table.flag("taxed"),
    )
    table.finish()
    return fee


def _read(settings: Settings, name: str) -> "_Table":
    path = private_file(settings, name)
    try:
        values = tomllib.loads(path.read_text(encoding="utf-8-sig"), parse_float=Decimal)
    except (tomllib.TOMLDecodeError, UnicodeDecodeError) as error:
        raise SettingsError(f"{name} can't be read. {error}") from error
    return _Table(name, values)


class _Table:
    """One part of a settings file.

    Every problem names the setting and never its value, which is private. A name that nothing reads
    is a problem too, because a misspelt fee would otherwise cost nothing.
    """

    def __init__(self, where: str, values: Mapping[str, Any]) -> None:
        self._where = where
        self._values = values
        self._seen: set[str] = set()

    def has(self, name: str) -> bool:
        return name in self._values

    def finish(self) -> None:
        if unknown := sorted(self._values.keys() - self._seen):
            raise SettingsError(f"{self._where} has {unknown[0]!r}, which isn't a setting.")

    def number(self, name: str) -> Decimal:
        value = self._get(name)
        if isinstance(value, bool) or not isinstance(value, int | Decimal):
            raise self._problem(name, "has to be a number, without quotes")
        number = Decimal(value)
        if not number.is_finite() or number < 0:
            raise self._problem(name, "has to be zero or more")
        return number

    def above_zero(self, name: str) -> Decimal:
        number = self.number(name)
        if not number:
            raise self._problem(name, "has to be more than zero")
        return number

    def optional(self, name: str) -> Decimal | None:
        return self.number(name) if self.has(name) else None

    def text(self, name: str) -> str:
        value = self._get(name)
        if not isinstance(value, str) or not value.strip():
            raise self._problem(name, "has to be text in quotes")
        return value

    def choice(self, name: str, allowed: tuple[str, ...]) -> str:
        value = self._get(name)
        if value not in allowed:
            raise self._problem(name, f"has to be one of: {', '.join(allowed)}")
        return str(value)

    def flag(self, name: str) -> bool:
        value = self._get(name) if self.has(name) else False
        if not isinstance(value, bool):
            raise self._problem(name, "has to be true or false, without quotes")
        return value

    def table(self, name: str) -> "_Table":
        value = self._get(name)
        if not isinstance(value, dict):
            raise self._problem(name, "has to be a section of its own")
        return _Table(f"{self._where}, {name},", value)

    def rows(self, name: str) -> list["_Table"]:
        value = self._get(name)
        if not isinstance(value, list) or not all(isinstance(row, dict) for row in value):
            raise self._problem(name, f"has to be sections that start with [[{name}]]")
        return [_Table(f"{self._where}, {name} {n},", row) for n, row in enumerate(value, 1)]

    def _get(self, name: str) -> object:
        if not self.has(name):
            raise SettingsError(f"{self._where} has no {name!r}.")
        self._seen.add(name)
        return self._values[name]

    def _problem(self, name: str, problem: str) -> SettingsError:
        return SettingsError(f"{self._where} {name!r} {problem}.")
