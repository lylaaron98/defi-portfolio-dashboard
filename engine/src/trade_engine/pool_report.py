"""Writes what a swap or a pool position would have done, for the terminal."""

from collections.abc import Iterator, Sequence
from decimal import Decimal

from trade_engine.costs import CENT
from trade_engine.pool_simulator import LowHigh, Position, Swap
from trade_engine.pools import PoolDetails

ESTIMATE = "ESTIMATE"
_LARGE_SHARE = Decimal("0.01")
_FEW_DAYS = 30


def name(details: PoolDetails) -> str:
    fee = f"{(details.fee * 100).normalize():f}"
    return f"{details.base_name}/{details.quote_name} on {details.exchange}, which charges {fee}%"


def position_lines(found: Position) -> Iterator[str]:
    opened, closed = found.opened, found.closed
    days = (closed.starts_at - opened.starts_at).total_seconds() / 86400
    change = (found.price_change - 1) * 100
    percent = found.impermanent_loss / found.held * 100
    yield f"{ESTIMATE}: {found.deposit:,.2f} dollars in {name(found.details)}"
    yield (
        f"  From {opened.starts_at:%Y-%m-%d %H:%M} to {closed.starts_at:%Y-%m-%d %H:%M} UTC,"
        f" {days:.1f} days. ETH went from {opened.price:,.2f} to {closed.price:,.2f}"
        f" ({change:+.1f}%)."
    )
    yield _row("", "Low network fee", "High network fee")
    yield _same("Fees earned", found.fees_earned)
    yield _same(f"Impermanent loss ({percent:.2f}%)", found.impermanent_loss)
    yield _pair("Network costs", LowHigh(-found.network.low, -found.network.high))
    yield _pair("Difference from holding", found.against_holding)
    yield (
        f"  Just holding both tokens would have ended at {found.held:,.2f}. The pool ends at"
        f" {found.held + found.against_holding.low:,.2f} or"
        f" {found.held + found.against_holding.high:,.2f}."
    )
    if found.share > _LARGE_SHARE:
        yield (
            f"  This is {found.share * 100:.1f}% of the pool, enough to change how others trade."
            " Trust it less."
        )
    if days < _FEW_DAYS:
        yield f"  Under {_FEW_DAYS} days is too short to say what a pool usually earns."


def swap_lines(swaps: Sequence[Swap]) -> Iterator[str]:
    """Several sizes of the same swap, so that the worse price of a bigger one shows."""
    first = swaps[0]
    details = first.details
    out = details.quote_name if first.selling else details.base_name
    given = details.base_name if first.selling else details.quote_name
    yield f"{ESTIMATE}: {given} for {out} in {name(details)}"
    yield (
        f"  After the last trade of {first.after.starts_at:%Y-%m-%d %H:%M} UTC, with ETH at"
        f" {first.after.price:,.2f}. Costs are in dollars."
    )
    for swap in swaps:
        low, high = swap.cost.low / swap.paid * 100, swap.cost.high / swap.paid * 100
        places = 2 if swap.selling else 6
        yield f"  {swap.paid:,.2f} dollars of {given} gives {swap.received:,.{places}f} {out}"
        yield _row("", "Low network fee", "High network fee")
        yield _same("Pool fee", swap.pool_fee)
        yield _same("Worse price for its size", swap.worse_price)
        yield _pair("Network costs", swap.network)
        yield _pair("Total cost", swap.cost)
        yield _row("Total cost, % of the swap", f"{low:.2f}%", f"{high:.2f}%")


def _same(label: str, amount: Decimal) -> str:
    return _pair(label, LowHigh(amount, amount))


def _pair(label: str, amounts: LowHigh) -> str:
    return _row(label, _money(amounts.low), _money(amounts.high))


def _money(amount: Decimal) -> str:
    return f"{amount.quantize(CENT) or Decimal(0):,.2f}"  # Never "-0.00".


def _row(label: str, low: str, high: str) -> str:
    return f"    {label:<30}{low:>18}{high:>18}"
