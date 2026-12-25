"""Hands prices to NautilusTrader, and carries out the trader's orders in it.

For each minute it's given one made-up quote: the bid and ask around the minute's last trade, at the
moment the minute was over. An order decided a minute earlier goes in then and fills at that quote.
Bars aren't used, because an order sent when a bar arrives fills at that same bar's close, which is
from before the decision:
https://nautilustrader.io/docs/latest/concepts/backtesting/bar-execution/
"""

import warnings
from collections import deque
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from itertools import batched

from nautilus_trader.backtest.engine import BacktestEngine, BacktestEngineConfig
from nautilus_trader.backtest.models import FeeModel
from nautilus_trader.config import LoggingConfig
from nautilus_trader.model.currencies import USD
from nautilus_trader.model.data import QuoteTick
from nautilus_trader.model.enums import AccountType, OmsType, OrderSide
from nautilus_trader.model.events import OrderFilled
from nautilus_trader.model.identifiers import InstrumentId, Symbol, Venue
from nautilus_trader.model.instruments import Equity
from nautilus_trader.model.objects import Money, Quantity
from nautilus_trader.model.objects import Price as Amount
from nautilus_trader.model.orders import Order
from nautilus_trader.trading.strategy import Strategy

from trade_engine.costs import Side, total
from trade_engine.fills import assumed_price
from trade_engine.prices import Price
from trade_engine.simulator import Balance, SimulatorError, Test, Trader

_VENUE = Venue("PAPER")
_CENTS = 2
# About a month of minutes. More at once takes more memory and isn't faster.
_AT_ONCE = 8_000
# An order fills in one go however large it is, as docs/costs.md says.
_PLENTY = Quantity.from_int(1_000_000_000)
_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
_MICROSECOND = timedelta(microseconds=1)


def run(test: Test, trader: Trader) -> Balance:
    engine = BacktestEngine(
        BacktestEngineConfig(logging=LoggingConfig(bypass_logging=True), run_analysis=False)
    )
    try:
        engine.add_venue(
            venue=_VENUE,
            oms_type=OmsType.NETTING,
            account_type=AccountType.CASH,
            base_currency=USD,
            starting_balances=[Money(test.account.starting_cash, USD)],
            fee_model=_Fees(test),
            # An order is carried out as soon as it's sent, so the rule then knows what it holds.
            use_message_queue=False,
        )
        share = Equity(
            instrument_id=InstrumentId(Symbol(test.instrument.id), _VENUE),
            raw_symbol=Symbol(test.instrument.id),
            currency=USD,
            price_precision=_CENTS,
            price_increment=Amount.from_str("0.01"),
            lot_size=Quantity.from_int(1),
            ts_event=0,
            ts_init=0,
        )
        engine.add_instrument(share)
        strategy = _Carrier(share.id, trader)
        engine.add_strategy(strategy)
        with warnings.catch_warnings():
            # It uses a part of pandas that's going away. That's theirs to fix.
            warnings.filterwarnings("ignore", message="Timestamp.utcnow", category=Warning)
            for prices in batched(test.prices, _AT_ONCE, strict=False):
                strategy.coming.extend(prices)
                engine.add_data([_quote(share.id, price, test) for price in prices])
                engine.run(streaming=True)
                engine.clear_data()
                if strategy.coming:
                    raise SimulatorError("The simulator stopped before the prices did.")
            engine.end()
        account = engine.kernel.portfolio.account(_VENUE)
        return Balance(
            cash=account.balance_total(USD).as_decimal(),
            held=Decimal(engine.kernel.portfolio.net_position(share.id)),
        )
    finally:
        engine.dispose()


class _Fees(FeeModel):  # type: ignore[misc]
    """The owner's fees, worked out from what the simulator says was traded."""

    def __init__(self, test: Test) -> None:
        super().__init__()
        self._test = test

    def get_commission(
        self, order: Order, fill_qty: Quantity, fill_px: Amount, instrument: Equity
    ) -> Money:
        side = Side.BUY if order.side == OrderSide.BUY else Side.SELL
        fees = self._test.costs.fees(
            self._test.instrument, side, fill_qty.as_decimal(), fill_px.as_decimal()
        )
        return Money(total(fees), USD)


class _Carrier(Strategy):  # type: ignore[misc]
    """Carries orders and prices between the trader and the simulator. It decides nothing."""

    def __init__(self, share: InstrumentId, trader: Trader) -> None:
        super().__init__()
        self.coming: deque[Price] = deque()
        self._share = share
        self._trader = trader

    def on_start(self) -> None:
        self.subscribe_quote_ticks(self._share)

    def on_quote_tick(self, tick: QuoteTick) -> None:
        price = self.coming.popleft()
        if tick.ts_event != _nanoseconds(price.known_at):
            raise SimulatorError(f"The simulator lost its place at {price.known_at}.")
        if fill := self._trader.order_for(price):
            side = OrderSide.BUY if fill.order.side is Side.BUY else OrderSide.SELL
            quantity = Quantity.from_str(str(fill.order.quantity))
            self.submit_order(self.order_factory.market(self._share, side, quantity))
        self._trader.decide(price)

    def on_order_filled(self, event: OrderFilled) -> None:
        self._trader.carried_out(
            event.last_px.as_decimal(), event.last_qty.as_decimal(), event.commission.as_decimal()
        )


def _quote(share: InstrumentId, price: Price, test: Test) -> QuoteTick:
    if not price.close:
        raise SimulatorError(f"The price at {price.starts_at} can't be used in this test.")
    gap = test.costs.gap(test.instrument, test.gap)
    known_at = _nanoseconds(price.known_at)
    return QuoteTick(
        instrument_id=share,
        bid_price=Amount(assumed_price(Side.SELL, price.close, gap), _CENTS),
        ask_price=Amount(assumed_price(Side.BUY, price.close, gap), _CENTS),
        bid_size=_PLENTY,
        ask_size=_PLENTY,
        ts_event=known_at,
        ts_init=known_at,
    )


def _nanoseconds(moment: datetime) -> int:
    return (moment - _EPOCH) // _MICROSECOND * 1_000
