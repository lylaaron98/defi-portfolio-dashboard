"""What the shared tests ask each source for. Every source in `SOURCES` needs an entry here.

Nothing here may contact a provider. A source that normally would needs SYNTHETIC responses.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

from aws_blockchain_server import USDC_ETH, SyntheticBlockchain
from binance_server import SyntheticBinance
from massive_server import SyntheticMassive

from trade_engine.adapters.sample import SampleSource
from trade_engine.instruments import CryptoPair, Instrument, Option, OptionType, Share
from trade_engine.price_source import PriceSource


@dataclass(frozen=True, slots=True, kw_only=True)
class Case:
    open: Callable[[], PriceSource]
    start: datetime
    end: datetime
    """Every instrument in `has_prices` has some from `start` up to `end`."""
    middle: datetime
    """A moment between them, with prices on both sides."""
    empty: tuple[datetime, datetime]
    """A stretch with no prices, such as a weekend."""
    has_prices: tuple[Instrument, ...]
    """One of each kind of instrument the source offers."""
    not_offered: Instrument


CASES = {
    "aws_blockchain": Case(
        open=lambda: SyntheticBlockchain().source(),
        start=datetime(2026, 1, 1, tzinfo=UTC),
        end=datetime(2026, 1, 3, tzinfo=UTC),
        middle=datetime(2026, 1, 1, 18, 0, tzinfo=UTC),
        empty=(datetime(2026, 1, 3, tzinfo=UTC), datetime(2026, 1, 5, tzinfo=UTC)),
        has_prices=(USDC_ETH,),
        not_offered=Share("SPY"),
    ),
    "binance": Case(
        open=lambda: SyntheticBinance().source(),
        start=datetime(2026, 1, 1, tzinfo=UTC),
        end=datetime(2026, 1, 3, tzinfo=UTC),
        middle=datetime(2026, 1, 1, 18, 0, tzinfo=UTC),
        empty=(datetime(2026, 1, 3, tzinfo=UTC), datetime(2026, 1, 5, tzinfo=UTC)),
        has_prices=(CryptoPair("ETH", "USDT"),),
        not_offered=Share("SPY"),
    ),
    "massive": Case(
        open=lambda: SyntheticMassive().source(),
        start=datetime(2026, 1, 5, 14, 30, tzinfo=UTC),
        end=datetime(2026, 1, 7, 21, 0, tzinfo=UTC),
        middle=datetime(2026, 1, 6, 18, 0, tzinfo=UTC),
        empty=(datetime(2026, 1, 3, tzinfo=UTC), datetime(2026, 1, 5, tzinfo=UTC)),
        has_prices=(
            Share("QQQ"),
            Option(Share("QQQ"), date(2026, 1, 7), Decimal(100), OptionType.CALL),
        ),
        not_offered=CryptoPair("ETH", "USDT"),
    ),
    "sample": Case(
        open=lambda: SampleSource.from_settings({}),
        start=datetime(2026, 1, 5, 14, 30, tzinfo=UTC),
        end=datetime(2026, 1, 6, 21, 0, tzinfo=UTC),
        middle=datetime(2026, 1, 5, 18, 0, tzinfo=UTC),
        empty=(datetime(2026, 1, 3, tzinfo=UTC), datetime(2026, 1, 5, tzinfo=UTC)),
        has_prices=(
            Share("SPY"),
            Option(Share("SPY"), date(2026, 1, 7), Decimal(100), OptionType.CALL),
        ),
        not_offered=CryptoPair("ETH", "USDT"),
    ),
}
