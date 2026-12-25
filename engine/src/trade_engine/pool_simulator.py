"""What a swap or a position in a simple pool would have cost or made. Nothing is ever sent.

A simple pool holds two tokens and spreads them across every price. What it holds of one, times what
it holds of the other, only grows through fees, and that alone sets its price. Uniswap explains the
sums at https://developers.uniswap.org/docs/protocols/v2/concepts/understanding-returns

Every figure is an estimate, because the trade or the position was never there. One dollar is one
USDC or USDT. See docs/pool-tests.md.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal

from trade_engine.costs import NetworkFees
from trade_engine.pools import ALL_PRICES, PoolDetails, PoolMinute

# How much work Ethereum does for each step, in gas. They're a little above the middle of a sample
# from 24 December 2026, in Ethereum's own records of Uniswap v2. Few of those added money.
APPROVE = 56_000
"""Letting the exchange take a token. ETH itself doesn't need it."""
SWAP = 135_000
ADD = 200_000
REMOVE = 220_000

_GWEI = Decimal("1e-9")
_DOLLARS = {"USDC", "USDT"}


class PoolError(ValueError):
    """This can't be simulated, because of what was asked for or what's stored."""


@dataclass(frozen=True, slots=True)
class LowHigh:
    """In dollars, with the low and the high network fee."""

    low: Decimal
    high: Decimal


@dataclass(frozen=True, slots=True, kw_only=True)
class Swap:
    """One swap, in dollars at the pool's price just before it."""

    details: PoolDetails
    after: PoolMinute
    """The swap comes straight after this minute's last trade."""
    selling: bool
    """Whether the coin was sold. Otherwise it was bought."""
    paid: Decimal
    pool_fee: Decimal
    worse_price: Decimal
    """What was lost because the swap itself moved the price."""
    received: Decimal
    """In the token that came out."""
    network: LowHigh

    @property
    def cost(self) -> LowHigh:
        rest = self.pool_fee + self.worse_price
        return LowHigh(rest + self.network.low, rest + self.network.high)


@dataclass(frozen=True, slots=True, kw_only=True)
class Position:
    """Money put in a pool and taken out again, in dollars. Half went in as each token."""

    details: PoolDetails
    opened: PoolMinute
    closed: PoolMinute
    """It went in and came out straight after these minutes' last trades."""
    deposit: Decimal
    held: Decimal
    """What the same two tokens would be worth at the end outside the pool."""
    impermanent_loss: Decimal
    """Zero or below: what the pool's rebalancing did, compared with holding, before any fee."""
    fees_earned: Decimal
    network: LowHigh
    share: Decimal
    """How much of the pool it was when it went in, such as 0.001 for 0.1%."""

    @property
    def against_holding(self) -> LowHigh:
        """Above zero if the pool did better than holding, after everything."""
        rest = self.fees_earned + self.impermanent_loss
        return LowHigh(rest - self.network.low, rest - self.network.high)

    @property
    def price_change(self) -> Decimal:
        """How many times the first price the last one is."""
        return self.closed.price / self.opened.price


def impermanent_loss(price_change: Decimal) -> Decimal:
    """How far behind holding a position falls, before fees, once the price is this many times what
    it was. -0.057 is 5.7% behind."""
    if price_change <= 0:
        raise PoolError("A price change is a number of times above zero, such as 2 for double.")
    return 2 * price_change.sqrt() / (1 + price_change) - 1


def simulate_swap(
    details: PoolDetails,
    after: PoolMinute,
    dollars: Decimal,
    fees: NetworkFees,
    *,
    selling: bool = False,
) -> Swap:
    """Swap this many dollars for the coin, or this many dollars' worth of the coin for dollars."""
    _check(details, dollars)
    price = after.price
    going_in, coming_out = after.quote_held, after.base_held
    amount = dollars
    if selling:
        going_in, coming_out, amount = coming_out, going_in, dollars / price
    # What the fee leaves moves along the pool's curve.
    kept = amount * (1 - details.fee)
    received = coming_out * kept / (going_in + kept)
    worth = received if selling else received * price
    pool_fee = dollars * details.fee
    return Swap(
        details=details,
        after=after,
        selling=selling,
        paid=dollars,
        pool_fee=pool_fee,
        worse_price=dollars - pool_fee - worth,
        received=received,
        network=_network(fees, (SWAP if selling else APPROVE + SWAP, price)),
    )


def simulate_position(
    details: PoolDetails, minutes: Sequence[PoolMinute], dollars: Decimal, fees: NetworkFees
) -> Position:
    """Put this many dollars in after the first minute, and take everything out after the last.

    It earns from the second minute on. Every trade that really happened still does, and pays the
    same fee, but the position takes its share of it from the others.
    """
    _check(details, dollars)
    if len(minutes) < 2:
        raise PoolError("A position needs at least two minutes with trades.")
    opened, closed = minutes[0], minutes[-1]
    # A provider's part of the pool is measured as the square root of its two amounts multiplied. It
    # stays the same when the price moves, and only fees make it grow.
    mine = started = _size(dollars / 2 / opened.price, dollars / 2)
    for minute in minutes[1:]:
        pool = _size(minute.base_held, minute.quote_held)
        mine *= 1 + (minute.growth - 1) * pool / (pool + mine)
    unit = 2 * closed.price.sqrt()
    held = dollars / 2 * (1 + closed.price / opened.price)
    return Position(
        details=details,
        opened=opened,
        closed=closed,
        deposit=dollars,
        held=held,
        impermanent_loss=held * impermanent_loss(closed.price / opened.price),
        fees_earned=(mine - started) * unit,
        network=_network(fees, (APPROVE + ADD, opened.price), (APPROVE + REMOVE, closed.price)),
        share=started / (started + _size(opened.base_held, opened.quote_held)),
    )


def _size(base: Decimal, quote: Decimal) -> Decimal:
    return (base * quote).sqrt()


def _network(fees: NetworkFees, *steps: tuple[int, Decimal]) -> LowHigh:
    """The gas of each step, with what an ETH was worth then."""
    ether = sum((gas * _GWEI * price for gas, price in steps), Decimal(0))
    return LowHigh(ether * fees.low, ether * fees.high)


def _check(details: PoolDetails, dollars: Decimal) -> None:
    name = f"{details.base_name}/{details.quote_name} on {details.exchange}"
    if details.type != ALL_PRICES:
        raise PoolError(
            f"{name} has {details.type}. Only pools that spread their money across all prices can"
            " be simulated so far."
        )
    # The price then also says what an ETH, and so the network fee, is worth in dollars.
    if details.base_name != "ETH" or details.quote_name not in _DOLLARS:
        raise PoolError(f"{name} isn't ETH and a dollar coin, so its costs can't be worked out.")
    if not (dollars.is_finite() and dollars > 0):
        raise PoolError("The amount has to be above zero, in dollars.")
