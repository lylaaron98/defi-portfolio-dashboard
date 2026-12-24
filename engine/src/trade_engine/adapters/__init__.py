"""Everything that knows about an outside provider. Nothing else in the engine does."""

from collections.abc import Callable, Iterable, Mapping

from trade_engine.originals import Original
from trade_engine.prices import Price

type Reader = Callable[[Original], Iterable[Price]]
"""Turns one stored response into prices.

It uses nothing but the response, so reading it again always gives the same prices. It raises
PriceError for a response it can't use.
"""

# One for each source whose originals the engine can read.
READERS: Mapping[str, Reader] = {}
