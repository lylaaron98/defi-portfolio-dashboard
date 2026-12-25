"""Made-up orders filled at made-up prices. SYNTHETIC: none of these comes from a provider."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from hypothesis import given
from hypothesis import strategies as st

from trade_engine.costs import CostError, GapSize, Side, load_costs
from trade_engine.fills import Fill, GapFrom, Missed, Order, TradeBook, trade_books
from trade_engine.instruments import Instrument, Option, OptionType, Pool, Share
from trade_engine.prices import Price, PriceKind
from trade_engine.settings import load_settings

SHARE = Share("TEST")
OPTION = Option(SHARE, date(2030, 1, 18), Decimal(500), OptionType.PUT)
DECIDED = datetime(2026, 3, 2, 15, 0, tzinfo=UTC)
COSTS = load_costs(load_settings({}))

amounts = st.integers(min_value=1, max_value=9_999_999).map(lambda n: Decimal(n) / 10_000)


def order(instrument: Instrument, side: Side, quantity: int = 1) -> Order:
    return Order(instrument, side, Decimal(quantity), DECIDED)


def trade(
    instrument: Instrument,
    last: str | Decimal,
    starts_at: datetime = DECIDED,
    volume: int | None = 10,
    kind: PriceKind = PriceKind.TRADE,
) -> Price:
    price = Decimal(last)
    return Price(
        instrument=instrument,
        source="sample",
        kind=kind,
        starts_at=starts_at,
        known_at=starts_at + timedelta(minutes=1),
        open=price,
        high=price,
        low=price,
        close=price,
        volume=None if volume is None else Decimal(volume),
    )


def quote(
    instrument: Instrument,
    bid: str | Decimal | None,
    ask: str | Decimal | None,
    starts_at: datetime = DECIDED,
    kind: PriceKind = PriceKind.QUOTE,
) -> Price:
    return Price(
        instrument=instrument,
        source="sample",
        kind=kind,
        starts_at=starts_at,
        known_at=starts_at + timedelta(minutes=1),
        bid=None if bid is None else Decimal(bid),
        ask=None if ask is None else Decimal(ask),
    )


def filled(attempt: Fill | Missed) -> Fill:
    assert isinstance(attempt, Fill)
    return attempt


@given(
    last=amounts,
    instrument=st.sampled_from([SHARE, OPTION]),
    size=st.sampled_from([GapSize.NARROW, GapSize.WIDE]),
    real=st.none() | st.tuples(amounts, amounts),
)
def test_buying_never_costs_less_than_the_last_trade_and_selling_never_earns_more(
    last: Decimal, instrument: Instrument, size: GapSize, real: tuple[Decimal, Decimal] | None
) -> None:
    book = TradeBook(COSTS, size)
    seen = quote(instrument, *real) if real else None
    buy = filled(book.fill(order(instrument, Side.BUY), trade(instrument, last), seen))
    sell = filled(book.fill(order(instrument, Side.SELL), trade(instrument, last), seen))
    shares = 100 if instrument == OPTION else 1
    assert buy.price >= last >= sell.price >= 0
    assert -buy.cash >= last * shares >= sell.cash
    assert min(buy.gap_cost, sell.gap_cost, buy.fee, sell.fee) >= 0


@given(last=amounts, side=st.sampled_from(Side))
def test_the_wide_gap_is_never_the_cheaper_one(last: Decimal, side: Side) -> None:
    narrow, wide = (
        filled(book.fill(order(OPTION, side), trade(OPTION, last)))
        for book in trade_books(COSTS, [OPTION])
    )
    assert wide.gap_cost >= narrow.gap_cost


def test_a_fill_shows_its_price_gap_and_fee_separately() -> None:
    # Wide gap: 6% of 4.00 is 0.24, so 0.12 each way. Fees: 2 x 0.80 is under the 2.00 minimum,
    # + 0.50 = 2.50, + 8% = 2.70, + 2 x 0.03 = 2.76.
    book = TradeBook(COSTS, GapSize.WIDE)
    buy = filled(book.fill(order(OPTION, Side.BUY, 2), trade(OPTION, "4")))
    assert (buy.last_trade, buy.price) == (Decimal(4), Decimal("4.12"))
    assert buy.gap_cost == 24
    assert buy.fee == Decimal("2.76")
    assert buy.cash == Decimal("-826.76")
    sell = filled(book.fill(order(OPTION, Side.SELL, 2), trade(OPTION, "4")))
    assert (sell.price, sell.gap_cost, sell.cash) == (
        Decimal("3.88"),
        Decimal(24),
        Decimal("773.24"),
    )


def test_part_of_a_cent_goes_against_the_trade() -> None:
    book = TradeBook(COSTS, GapSize.ASSUMED)
    buy = filled(book.fill(order(SHARE, Side.BUY), trade(SHARE, "500.0051")))
    sell = filled(book.fill(order(SHARE, Side.SELL), trade(SHARE, "500.0051")))
    assert (buy.price, sell.price) == (Decimal("500.02"), Decimal("499.99"))


def test_an_option_test_runs_twice_and_a_share_test_once() -> None:
    assert [book.gap for book in trade_books(COSTS, [SHARE, OPTION])] == ["narrow", "wide"]
    assert [book.gap for book in trade_books(COSTS, [SHARE])] == ["assumed"]


def test_an_option_test_cant_run_without_choosing_a_gap() -> None:
    with pytest.raises(CostError, match="narrow or the wide"):
        TradeBook(COSTS, GapSize.ASSUMED).fill(order(OPTION, Side.BUY), None)


@pytest.mark.parametrize("side", Side)
@pytest.mark.parametrize("minute", [None, trade(OPTION, "2", volume=0)])
def test_with_no_trade_in_the_minute_nothing_fills_and_the_attempt_is_kept(
    side: Side, minute: Price | None
) -> None:
    book = TradeBook(COSTS, GapSize.NARROW)
    asked = order(OPTION, side)
    # Not even a real quote stands in for a trade.
    missed = book.fill(asked, minute, quote(OPTION, "1.9", "2.1"))
    done = book.fill(asked, trade(OPTION, "2"))
    assert missed == Missed(asked, "There was no trade in that minute.")
    assert book.attempts == [missed, done]


def test_a_real_quote_is_used_instead_of_the_assumed_gap() -> None:
    book = TradeBook(COSTS, GapSize.WIDE)
    real = quote(OPTION, "3.99", "4.03")
    buy = filled(book.fill(order(OPTION, Side.BUY), trade(OPTION, "4"), real))
    sell = filled(book.fill(order(OPTION, Side.SELL), trade(OPTION, "4"), real))
    assert (buy.price, sell.price) == (Decimal("4.03"), Decimal("3.99"))
    assert buy.gap_from == sell.gap_from == GapFrom.QUOTE


def test_a_quote_better_than_the_last_trade_gives_no_benefit() -> None:
    book = TradeBook(COSTS, GapSize.NARROW)
    better = quote(OPTION, "3.80", "3.90")
    buy = filled(book.fill(order(OPTION, Side.BUY), trade(OPTION, "4"), better))
    assert (buy.price, buy.gap_cost) == (Decimal(4), Decimal(0))


@pytest.mark.parametrize(("bid", "ask"), [("4.10", "4.00"), (None, "4.10"), ("3.90", None)])
def test_half_a_quote_or_one_the_wrong_way_round_isnt_used(
    bid: str | None, ask: str | None
) -> None:
    attempt = TradeBook(COSTS, GapSize.NARROW).fill(
        order(OPTION, Side.BUY), trade(OPTION, "4"), quote(OPTION, bid, ask)
    )
    assert filled(attempt).gap_from is GapFrom.ASSUMED


def test_an_option_nobody_wants_cant_be_sold() -> None:
    book = TradeBook(COSTS, GapSize.NARROW)
    real = quote(OPTION, "0", "0.05")
    assert isinstance(book.fill(order(OPTION, Side.SELL), trade(OPTION, "0.01"), real), Missed)
    assert isinstance(book.fill(order(OPTION, Side.BUY), trade(OPTION, "0.01"), real), Fill)


@pytest.mark.parametrize("kind", [PriceKind.INDICATIVE, PriceKind.CALCULATED])
def test_only_real_trades_and_quotes_count(kind: PriceKind) -> None:
    book = TradeBook(COSTS, GapSize.NARROW)
    asked = order(OPTION, Side.BUY)
    with pytest.raises(CostError, match="needs a trade price"):
        book.fill(asked, trade(OPTION, "2", kind=kind))
    with pytest.raises(CostError, match="needs a quote price"):
        book.fill(asked, trade(OPTION, "2"), quote(OPTION, "1", "2", kind=kind))


def test_a_minute_from_before_the_decision_is_refused() -> None:
    book = TradeBook(COSTS, GapSize.ASSUMED)
    earlier = trade(SHARE, "500", DECIDED - timedelta(minutes=1))
    with pytest.raises(CostError, match="began before the decision"):
        book.fill(order(SHARE, Side.BUY), earlier)


def test_prices_that_dont_belong_together_are_refused() -> None:
    book = TradeBook(COSTS, GapSize.NARROW)
    with pytest.raises(CostError, match="can't fill"):
        book.fill(order(OPTION, Side.BUY), trade(SHARE, "500"))
    later = quote(OPTION, "1", "2", DECIDED + timedelta(minutes=1))
    with pytest.raises(CostError, match="different minutes"):
        book.fill(order(OPTION, Side.BUY), trade(OPTION, "2"), later)


def test_orders_that_make_no_sense_are_refused() -> None:
    with pytest.raises(CostError, match="above zero"):
        order(SHARE, Side.BUY, 0)
    with pytest.raises(CostError, match="can't be split"):
        Order(OPTION, Side.BUY, Decimal("0.5"), DECIDED)
    with pytest.raises(CostError, match="no time zone"):
        Order(SHARE, Side.BUY, Decimal(1), DECIDED.replace(tzinfo=None))
    with pytest.raises(CostError, match="only for shares, options and crypto pairs"):
        order(Pool(1, "0x" + "1" * 40), Side.BUY)
