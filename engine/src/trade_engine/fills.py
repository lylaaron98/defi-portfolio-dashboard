"""Fills made-up orders at a past price, with the gap and fees taken off. Nothing is ever sent.

An order fills around the last trade in a minute that began once the decision was made. Buying costs
more than that trade and selling earns less, by half the assumed gap or by a real quote. With no
trade in the minute there's nothing to fill against, so the attempt is kept as missed.
"""

from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from enum import StrEnum

from trade_engine.costs import CENT, CostError, Costs, Fee, Gap, GapSize, Side, total, units
from trade_engine.instruments import Instrument, Option
from trade_engine.prices import Price, PriceKind


@dataclass(frozen=True, slots=True)
class Order:
    instrument: Instrument
    side: Side
    quantity: Decimal
    """Shares, whole option contracts, or coins, which can be split."""
    decided_at: datetime

    def __post_init__(self) -> None:
        if self.decided_at.utcoffset() is None:
            raise CostError("decided_at has no time zone.")
        if not self.quantity.is_finite() or self.quantity <= 0:
            raise CostError("An order needs a quantity above zero.")
        if isinstance(self.instrument, Option) and self.quantity % 1:
            raise CostError("Option contracts can't be split.")
        units(self.instrument)


class GapFrom(StrEnum):
    ASSUMED = "assumed"
    QUOTE = "quote"


@dataclass(frozen=True, slots=True, kw_only=True)
class Fill:
    order: Order
    minute: datetime
    """When the minute it filled in began."""
    last_trade: Decimal
    price: Decimal
    """What was paid or received for one share, with the gap already in it."""
    gap_from: GapFrom
    fees: tuple[Fee, ...]

    @property
    def gap_cost(self) -> Decimal:
        """How much worse than the last trade, for the whole order. Already part of the price."""
        return abs(self.price - self.last_trade) * self._shares

    @property
    def fee(self) -> Decimal:
        """Every fee and any tax, to the cent. Not part of the price."""
        return total(self.fees)

    @property
    def value(self) -> Decimal:
        """What was paid or received for the whole order, before fees."""
        return self.price * self._shares

    @property
    def cash(self) -> Decimal:
        """What it does to the account: below zero for a purchase."""
        return (self.value if self.order.side is Side.SELL else -self.value) - self.fee

    @property
    def _shares(self) -> Decimal:
        return self.order.quantity * units(self.order.instrument)


@dataclass(frozen=True, slots=True)
class Missed:
    """An order that couldn't be filled, and why."""

    order: Order
    reason: str


class TradeBook:
    """Fills orders with one size of gap, and keeps every attempt in order.

    Use `trade_books` to get the right ones for a test.
    """

    def __init__(self, costs: Costs, gap: GapSize) -> None:
        self.gap = gap
        self.attempts: list[Fill | Missed] = []
        self._costs = costs

    def fill(
        self,
        order: Order,
        trade: Price | None,
        quote: Price | None = None,
        *,
        cash: Decimal | None = None,
        largest: Decimal | None = None,
    ) -> Fill | Missed:
        """`trade` is the minute to use, or None if it had no trades. `quote` is its real quote.

        With `cash`, an order that would cost more than that is missed. `largest` does the same
        for a purchase worth more than that before fees.
        """
        # Asked for first, so a wrong gap or instrument is an error even in an empty minute.
        gap = self._costs.gap(order.instrument, self.gap)
        for price, kind in ((trade, PriceKind.TRADE), (quote, PriceKind.QUOTE)):
            if price is not None:
                _check(order, price, kind)
        if trade and quote and trade.starts_at != quote.starts_at:
            raise CostError("The trade and the quote are from different minutes.")
        attempt = self._attempt(order, trade, quote, gap)
        if cash is not None and isinstance(attempt, Fill) and cash + attempt.cash < 0:
            attempt = Missed(order, "There wasn't enough money left at that minute's price.")
        if (
            largest is not None
            and isinstance(attempt, Fill)
            and order.side is Side.BUY
            and attempt.value > largest
        ):
            attempt = Missed(order, "It had gone above the largest trade allowed.")
        self.attempts.append(attempt)
        return attempt

    def miss(self, order: Order, reason: str) -> Missed:
        """Keep an order that there was no minute to fill in."""
        missed = Missed(order, reason)
        self.attempts.append(missed)
        return missed

    def _attempt(
        self, order: Order, trade: Price | None, quote: Price | None, gap: Gap
    ) -> Fill | Missed:
        last = trade.close if trade else None
        if trade is None or not last or trade.volume == 0 or trade.trades == 0:
            return Missed(order, "There was no trade in that minute.")
        real = _real_price(order.side, quote)
        if real == 0:
            return Missed(order, "Nobody was offering to buy in that minute.")
        price = assumed_price(order.side, last, gap) if real is None else real
        # A quote can be better than the last trade, which came at another moment in the minute. A
        # test never gets the benefit of that.
        price = max(price, last) if order.side is Side.BUY else min(price, last)
        return Fill(
            order=order,
            minute=trade.starts_at,
            last_trade=last,
            price=price,
            gap_from=GapFrom.ASSUMED if real is None else GapFrom.QUOTE,
            fees=self._costs.fees(order.instrument, order.side, order.quantity, price),
        )


def trade_books(costs: Costs, instruments: Collection[Instrument]) -> tuple[TradeBook, ...]:
    """One book for each time a test has to run: twice if it trades any option, otherwise once."""
    if any(isinstance(instrument, Option) for instrument in instruments):
        return TradeBook(costs, GapSize.NARROW), TradeBook(costs, GapSize.WIDE)
    return (TradeBook(costs, GapSize.ASSUMED),)


def _check(order: Order, price: Price, kind: PriceKind) -> None:
    if price.kind is not kind:
        raise CostError(f"An order needs a {kind} price here, not a {price.kind} one.")
    if price.instrument != order.instrument:
        raise CostError(f"A price for {price.instrument.id} can't fill {order.instrument.id}.")
    if price.starts_at < order.decided_at:
        raise CostError(f"The minute at {price.starts_at} began before the decision was made.")


def _real_price(side: Side, quote: Price | None) -> Decimal | None:
    """The bid or ask from a real quote, or None if there isn't a usable one."""
    if quote is None or not quote.ask or quote.bid is None or quote.bid > quote.ask:
        return None
    return quote.ask if side is Side.BUY else quote.bid


def assumed_price(side: Side, last: Decimal, gap: Gap) -> Decimal:
    """The assumed ask for a purchase, or the assumed bid for a sale, in whole cents."""
    half = gap.around(last) / 2
    if side is Side.BUY:
        return (last + half).quantize(CENT, ROUND_CEILING)
    return max(last - half, Decimal(0)).quantize(CENT, ROUND_FLOOR)
