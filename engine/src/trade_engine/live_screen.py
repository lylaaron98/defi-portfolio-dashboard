"""Shows live quotes in the terminal, as a table that updates in place."""

import os
from collections.abc import Iterable, Iterator, Sequence
from datetime import datetime
from decimal import Decimal
from typing import TextIO
from zoneinfo import ZoneInfo

from trade_engine.instruments import Instrument, Share, parse_id
from trade_engine.live import Quote

_MARKET_TIME = ZoneInfo("America/New_York")
_HEADING = ("Name", "Last", "Bid", "Ask", "Bid size", "Ask size", "Last trade (New York)")


def instrument_named(name: str) -> Instrument:
    """A share by its symbol, or anything by its id, such as option:US:SPY:2028-01-21:C:750."""
    return parse_id(name) if ":" in name else Share(name.upper())


def show(quotes: Iterator[Quote], instruments: Sequence[Instrument], screen: TextIO) -> None:
    """Draw every change until the quotes stop. Without a terminal, each change is a new line."""
    latest = {instrument: Quote(instrument=instrument) for instrument in instruments}
    width = max(len(_name(instrument)) for instrument in instruments) + 2
    in_place = screen.isatty()
    if in_place and os.name == "nt":
        # Older Windows terminals only understand the codes below after a command has run.
        os.system("")  # noqa: S605, S607
    screen.write(f"{_line(_HEADING, width)}\n")
    if in_place:
        screen.write(_table(latest.values(), width))
    screen.flush()
    for quote in quotes:
        latest[quote.instrument] = quote
        if in_place:
            # Go back up to the first row, then write over it.
            screen.write(f"\x1b[{len(latest)}A{_table(latest.values(), width)}")
        else:
            screen.write(f"{_row(quote, width)}\n")
        screen.flush()


def _table(quotes: Iterable[Quote], width: int) -> str:
    # The code at the start of each line clears what was there.
    return "".join(f"\x1b[2K{_row(quote, width)}\n" for quote in quotes)


def _name(instrument: Instrument) -> str:
    return instrument.symbol if isinstance(instrument, Share) else instrument.id


def _row(quote: Quote, width: int) -> str:
    amounts = (quote.last, quote.bid, quote.ask)
    sizes = (quote.bid_size, quote.ask_size)
    cells = (
        _name(quote.instrument),
        *("-" if amount is None else _price(amount) for amount in amounts),
        *("-" if size is None else f"{size:,f}" for size in sizes),
        _time(quote.last_at),
    )
    return _line(cells, width)


def _line(cells: Sequence[str], width: int) -> str:
    name, *others, when = cells
    return "".join([f"{name:<{width}}", *(f"{cell:>12}" for cell in others), f"  {when}"])


def _price(amount: Decimal) -> str:
    """Two decimals, or up to four when a price needs them."""
    cents = amount.quantize(Decimal("0.01"))
    return f"{cents:,}" if cents == amount else f"{amount.normalize():,f}"


def _time(at: datetime | None) -> str:
    return "-" if at is None else f"{at.astimezone(_MARKET_TIME):%d %b %H:%M:%S}"
