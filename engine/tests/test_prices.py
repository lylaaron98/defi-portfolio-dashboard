"""SYNTHETIC prices only."""

from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

import pytest

from trade_engine.instruments import Share
from trade_engine.prices import Price, PriceError, PriceKind

START = datetime(2028, 1, 3, 14, 30, tzinfo=UTC)
GOOD: dict[str, Any] = {
    "instrument": Share("SPY"),
    "source": "sample",
    "kind": PriceKind.TRADE,
    "starts_at": START,
    "known_at": START + timedelta(minutes=1),
    "open": Decimal("10"),
    "high": Decimal("12"),
    "low": Decimal("9"),
    "close": Decimal("11"),
}


def build(**changes: Any) -> Price:
    return Price(**{**GOOD, **changes})


def test_times_are_kept_in_utc() -> None:
    new_york = timezone(timedelta(hours=-5))
    price = build(
        starts_at=START.astimezone(new_york),
        known_at=(START + timedelta(minutes=1)).astimezone(new_york),
    )
    assert price.starts_at.tzinfo is UTC
    assert price == build()


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"starts_at": START.replace(tzinfo=None)}, "starts_at has no time zone"),
        ({"known_at": START.replace(tzinfo=None)}, "known_at has no time zone"),
        ({"source": ""}, "source name"),
        ({"source": "Sample Data"}, "source name"),
        ({"known_at": START + timedelta(seconds=59)}, "before the price's own time"),
        ({"seconds": 3600}, "before the price's own time"),
        ({"seconds": 0}, "at least one second"),
        ({"starts_at": START - timedelta(seconds=1)}, "whole minute"),
        ({"open": Decimal("NaN")}, "open is NaN"),
        ({"volume": Decimal("Infinity")}, "volume is Infinity"),
        ({"bid": Decimal("-1")}, "bid is -1"),
        ({"trades": -1}, "trades is below zero"),
        ({"high": Decimal("10.5")}, "high and low"),
        ({"low": Decimal("10.5")}, "high and low"),
        ({"close": None}, "together or not at all"),
        ({"open": None, "high": None, "low": None, "close": None}, "needs an open"),
    ],
)
def test_a_bad_price_is_refused(change: dict[str, Any], message: str) -> None:
    with pytest.raises(PriceError, match=message):
        build(**change)


def test_a_quote_needs_a_bid_or_an_ask() -> None:
    no_trades = dict.fromkeys(("open", "high", "low", "close"))
    with pytest.raises(PriceError, match="no price"):
        build(kind=PriceKind.QUOTE, **no_trades)
    assert build(kind=PriceKind.QUOTE, **no_trades, ask=Decimal("0.05")).bid is None
