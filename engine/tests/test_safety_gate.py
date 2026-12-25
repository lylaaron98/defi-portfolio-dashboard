"""The owner's limits, checked before every made-up trade. SYNTHETIC only."""

from datetime import date
from decimal import Decimal

from trade_engine.costs import Account, Side
from trade_engine.safety_gate import SafetyGate

MONDAY, TUESDAY = date(2026, 1, 5), date(2026, 1, 6)
ACCOUNT = Account(
    starting_cash=Decimal(10000),
    trade_size=Decimal(2000),
    largest_trade=Decimal(2500),
    daily_loss_limit=Decimal(100),
)


def allowed(gate: SafetyGate, side: Side = Side.BUY, worth: int = 2000, cash: int = 10000) -> bool:
    return gate.problem(side, Decimal(worth), Decimal(cash)) is None


def test_a_purchase_above_the_largest_trade_or_the_cash_is_refused() -> None:
    gate = SafetyGate(ACCOUNT)
    assert allowed(gate, worth=2500)
    assert not allowed(gate, worth=2501)
    assert not allowed(gate, worth=2000, cash=1999)


def test_trading_stops_at_exactly_the_limit_and_until_the_next_day() -> None:
    gate = SafetyGate(ACCOUNT)
    gate.update(MONDAY, Decimal("9900.01"))
    assert allowed(gate)
    gate.update(MONDAY, Decimal(9900))
    assert not allowed(gate)
    # A recovery doesn't bring trading back that day.
    gate.update(MONDAY, Decimal(10500))
    assert not allowed(gate)
    gate.update(TUESDAY, Decimal(10500))
    assert allowed(gate)
    assert gate.stopped_days == [MONDAY]


def test_a_day_is_measured_from_the_end_of_the_one_before() -> None:
    gate = SafetyGate(ACCOUNT)
    gate.update(MONDAY, Decimal(12000))
    # Falling from a gain is still a loss for Tuesday, and so is a fall overnight.
    gate.update(TUESDAY, Decimal(11900))
    assert gate.stopped_days == [TUESDAY]


def test_what_is_held_can_always_be_sold() -> None:
    gate = SafetyGate(ACCOUNT)
    gate.update(MONDAY, Decimal(5000))
    assert gate.stopped
    assert allowed(gate, Side.SELL, worth=9000, cash=0)
