"""Hands prices to NautilusTrader, and carries out the trader's orders in it.

For each minute it's given one made-up quote: the bid and ask around the minute's last trade, at the
moment the minute was over. An order decided a minute earlier goes in then and fills at that quote.
Bars aren't used, because an order sent when a bar arrives fills at that same bar's close, which is
from before the decision:
https://nautilustrader.io/docs/latest/concepts/backtesting/bar-execution/
"""

import warnings
from collections import deque
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from functools import cache
from itertools import batched, groupby

from nautilus_trader.backtest.engine import BacktestEngine, BacktestEngineConfig
from nautilus_trader.backtest.models import FeeModel
from nautilus_trader.config import LoggingConfig
from nautilus_trader.core.data import Data
from nautilus_trader.model.currencies import USD, USDT
from nautilus_trader.model.data import InstrumentClose, QuoteTick, TradeTick
from nautilus_trader.model.enums import (
    AccountType,
    AggressorSide,
    AssetClass,
    InstrumentCloseType,
    OmsType,
    OptionKind,
    OrderSide,
)
from nautilus_trader.model.events import OrderFilled
from nautilus_trader.model.identifiers import InstrumentId, Symbol, TradeId, Venue
from nautilus_trader.model.instruments import (
    CurrencyPair,
    Equity,
    IndexInstrument,
    OptionContract,
)
from nautilus_trader.model.objects import Currency, Money, Quantity
from nautilus_trader.model.objects import Price as Amount
from nautilus_trader.model.orders import Order
from nautilus_trader.trading.strategy import Strategy

from trade_engine.costs import SHARES_IN_A_CONTRACT, Side, total
from trade_engine.fills import assumed_price
from trade_engine.instruments import CryptoPair, Instrument, Option, OptionType, parse_id
from trade_engine.market_hours import session_at
from trade_engine.option_prices import OptionPrices
from trade_engine.option_simulator import closing_price
from trade_engine.prices import Price
from trade_engine.simulator import COIN_STEP, Balance, SimulatorError, Test, Trader

_VENUE = Venue("PAPER")
_CENTS = 2
# About a month of minutes. More at once takes more memory and isn't faster.
_AT_ONCE = 8_000
# An order fills in one go however large it is, as docs/costs.md says.
_PLENTY = Quantity.from_int(1_000_000_000)
_COIN_PLACES = -int(COIN_STEP.as_tuple().exponent)
_PLENTY_OF_COINS = Quantity(1_000_000_000, _COIN_PLACES)
_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
# An option expires when it's told to, so its own date only has to be out of the way.
_NEVER = 7_258_118_400_000_000_000
_MICROSECOND = timedelta(microseconds=1)


def run(test: Test, trader: Trader) -> Balance:
    engine = BacktestEngine(
        BacktestEngineConfig(logging=LoggingConfig(bypass_logging=True), run_analysis=False)
    )
    money = _money(test.instrument)
    try:
        engine.add_venue(
            venue=_VENUE,
            oms_type=OmsType.NETTING,
            account_type=AccountType.CASH,
            # Without one, it also keeps count of the coins, which it insists on for crypto.
            base_currency=None if isinstance(test.instrument, CryptoPair) else money,
            starting_balances=[Money(test.account.starting_cash, money)],
            fee_model=_Fees(test),
            # An order is carried out as soon as it's sent, so the rule then knows what it holds.
            use_message_queue=False,
        )
        days = _shares(test) if test.options is None else _with_options(test, test.options)
        share = _nautilus_id(test.instrument)
        if test.options is not None:
            engine.add_instrument(_settling_price(share))
        elif isinstance(test.instrument, CryptoPair):
            engine.add_instrument(_pair(share, test.instrument))
        else:
            engine.add_instrument(_share(share))
        strategy = _Carrier(share, trader)
        engine.add_strategy(strategy)
        contracts: set[Option] = set()
        with warnings.catch_warnings():
            # It uses a part of pandas that's going away. That's theirs to fix.
            warnings.filterwarnings("ignore", message="Timestamp.utcnow", category=Warning)
            for prices, options, data in days:
                for option in sorted(options - contracts, key=lambda option: option.id):
                    engine.add_instrument(_contract(option, share))
                contracts |= options
                strategy.coming.extend(prices)
                engine.add_data(data)
                engine.run(streaming=True)
                engine.clear_data()
                if strategy.coming:
                    raise SimulatorError("The simulator stopped before the prices did.")
            engine.end()
        portfolio = engine.kernel.portfolio
        traded = [test.instrument] if test.options is None else contracts
        return Balance(
            cash=portfolio.account(_VENUE).balance_total(money).as_decimal(),
            held=sum(
                (Decimal(portfolio.net_position(_nautilus_id(each))) for each in traded),
                Decimal(0),
            ),
        )
    finally:
        engine.dispose()


type _Batch = tuple[Sequence[Price], set[Option], list[Data]]
"""Share prices, the options to have ready for them, and all of it as NautilusTrader wants it."""


def _shares(test: Test) -> Iterator[_Batch]:
    share = _nautilus_id(test.instrument)
    for prices in batched(test.prices, _AT_ONCE, strict=False):
        yield prices, set(), [_quote(share, price, test) for price in prices]


def _with_options(test: Test, stored: OptionPrices) -> Iterator[_Batch]:
    """One day at a time, because there are so many. The share comes last in each minute.

    An option is settled by NautilusTrader itself, from the share's last trade before the session
    closes. It's told when, because its own timer would go off just before that trade.
    """
    share = _nautilus_id(test.instrument)
    ids = cache(_nautilus_id)
    contracts: set[Option] = set()
    for session, found in groupby(
        test.prices, lambda price: session_at(price.instrument, price.starts_at)
    ):
        prices = list(found)
        minutes = stored.on(session.day) if session else {}
        contracts |= {option for minute in minutes.values() for option in minute}
        data: list[Data] = []
        for price in prices:
            for option, trade in minutes.get(price.starts_at, {}).items():
                data.append(_quote(ids(option), trade, test, price.known_at))
            data.append(_trade(share, price))
            if session and price.known_at >= session.closes:
                data += [
                    _expired(ids(option), price.known_at)
                    for option in sorted(contracts, key=lambda option: option.id)
                    if option.expiry == session.day
                ]
        yield prices, set(contracts), data


class _Fees(FeeModel):  # type: ignore[misc]
    """The owner's fees, worked out from what the simulator says was traded."""

    def __init__(self, test: Test) -> None:
        super().__init__()
        self._test = test
        self._money = _money(test.instrument)

    def get_commission(
        self, order: Order, fill_qty: Quantity, fill_px: Amount, instrument: Equity | OptionContract
    ) -> Money:
        side = Side.BUY if order.side == OrderSide.BUY else Side.SELL
        fees = self._test.costs.fees(
            parse_id(instrument.raw_symbol.value), side, fill_qty.as_decimal(), fill_px.as_decimal()
        )
        return Money(total(fees), self._money)


class _Carrier(Strategy):  # type: ignore[misc]
    """Carries orders and prices between the trader and the simulator. It decides nothing."""

    def __init__(self, share: InstrumentId, trader: Trader) -> None:
        super().__init__()
        self.coming: deque[Price] = deque()
        self._share = share
        self._trader = trader

    def on_start(self) -> None:
        self.subscribe_quote_ticks(self._share)
        self.subscribe_trade_ticks(self._share)

    def on_quote_tick(self, tick: QuoteTick) -> None:
        self._next(tick)

    def on_trade_tick(self, tick: TradeTick) -> None:
        self._next(tick)

    def _next(self, tick: QuoteTick | TradeTick) -> None:
        price = self.coming.popleft()
        if tick.ts_event != _nanoseconds(price.known_at):
            raise SimulatorError(f"The simulator lost its place at {price.known_at}.")
        if fill := self._trader.order_for(price):
            side = OrderSide.BUY if fill.order.side is Side.BUY else OrderSide.SELL
            of = _nautilus_id(fill.order.instrument)
            # Given as text, it would lose a zero at the end and be refused.
            places = _COIN_PLACES if isinstance(fill.order.instrument, CryptoPair) else 0
            quantity = Quantity(fill.order.quantity, places)
            self.submit_order(self.order_factory.market(of, side, quantity))
        self._trader.decide(price)

    def on_order_filled(self, event: OrderFilled) -> None:
        if self._trader.to_settle:
            self._trader.was_settled(event.last_px.as_decimal(), event.last_qty.as_decimal())
            return
        self._trader.carried_out(
            event.last_px.as_decimal(), event.last_qty.as_decimal(), event.commission.as_decimal()
        )


def _nautilus_id(instrument: Instrument) -> InstrumentId:
    return InstrumentId(Symbol(instrument.id), _VENUE)


def _money(instrument: Instrument) -> Currency:
    """What the account is kept in. NautilusTrader rounds US dollars to a cent, but part of a coin
    comes to part of a cent. It keeps USDT, which the engine counts as a dollar, to eight places."""
    return USDT if isinstance(instrument, CryptoPair) else USD


def _pair(name: InstrumentId, pair: CryptoPair) -> CurrencyPair:
    return CurrencyPair(
        instrument_id=name,
        raw_symbol=name.symbol,
        base_currency=Currency.from_str(pair.base),
        quote_currency=USDT,
        price_precision=_CENTS,
        size_precision=_COIN_PLACES,
        price_increment=Amount.from_str("0.01"),
        size_increment=Quantity.from_str(str(COIN_STEP)),
        ts_event=0,
        ts_init=0,
    )


def _share(share: InstrumentId) -> Equity:
    return Equity(
        instrument_id=share,
        raw_symbol=share.symbol,
        currency=USD,
        price_precision=_CENTS,
        price_increment=Amount.from_str("0.01"),
        lot_size=Quantity.from_int(1),
        ts_event=0,
        ts_init=0,
    )


def _settling_price(share: InstrumentId) -> IndexInstrument:
    """The share, as something options are settled from in cash. It can't be traded."""
    return IndexInstrument(
        instrument_id=share,
        raw_symbol=share.symbol,
        currency=USD,
        price_precision=_CENTS,
        size_precision=0,
        price_increment=Amount.from_str("0.01"),
        size_increment=Quantity.from_int(1),
        ts_event=0,
        ts_init=0,
    )


def _contract(option: Option, share: InstrumentId) -> OptionContract:
    name = _nautilus_id(option)
    return OptionContract(
        instrument_id=name,
        raw_symbol=name.symbol,
        asset_class=AssetClass.EQUITY,
        currency=USD,
        price_precision=_CENTS,
        price_increment=Amount.from_str("0.01"),
        multiplier=Quantity.from_int(SHARES_IN_A_CONTRACT),
        lot_size=Quantity.from_int(1),
        underlying=share.symbol.value,
        option_kind=OptionKind.CALL if option.type is OptionType.CALL else OptionKind.PUT,
        strike_price=Amount.from_str(f"{option.strike:.3f}"),
        activation_ns=0,
        expiration_ns=_NEVER,
        ts_event=0,
        ts_init=0,
    )


def _quote(name: InstrumentId, price: Price, test: Test, at: datetime | None = None) -> QuoteTick:
    if not price.close:
        raise SimulatorError(f"The price at {price.starts_at} can't be used in this test.")
    gap = test.costs.gap(price.instrument, test.gap)
    size = _PLENTY_OF_COINS if isinstance(price.instrument, CryptoPair) else _PLENTY
    known_at = _nanoseconds(at or price.known_at)
    return QuoteTick(
        instrument_id=name,
        bid_price=Amount(assumed_price(Side.SELL, price.close, gap), _CENTS),
        ask_price=Amount(assumed_price(Side.BUY, price.close, gap), _CENTS),
        bid_size=size,
        ask_size=size,
        ts_event=known_at,
        ts_init=known_at,
    )


def _trade(share: InstrumentId, price: Price) -> TradeTick:
    known_at = _nanoseconds(price.known_at)
    return TradeTick(
        instrument_id=share,
        price=Amount(closing_price(price), _CENTS),
        size=_PLENTY,
        aggressor_side=AggressorSide.NO_AGGRESSOR,
        trade_id=TradeId(str(known_at)),
        ts_event=known_at,
        ts_init=known_at,
    )


def _expired(option: InstrumentId, at: datetime) -> InstrumentClose:
    return InstrumentClose(
        instrument_id=option,
        # It needs a price here, but settles from the share's.
        close_price=Amount(0, _CENTS),
        close_type=InstrumentCloseType.CONTRACT_EXPIRED,
        ts_event=_nanoseconds(at),
        ts_init=_nanoseconds(at),
    )


def _nanoseconds(moment: datetime) -> int:
    return (moment - _EPOCH) // _MICROSECOND * 1_000
