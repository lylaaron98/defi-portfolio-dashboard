"""One set of tests for every price source. A source is ready to use when it passes them all."""

import os
from datetime import UTC, date, datetime, timedelta

import psycopg
import pytest
from source_cases import CASES, Case

from trade_engine.adapters import READERS, SOURCES
from trade_engine.database import Databases
from trade_engine.instruments import Instrument, InstrumentError, Option, Pool, Share
from trade_engine.originals import Original, open_store
from trade_engine.price_source import PriceSource
from trade_engine.price_store import load_prices
from trade_engine.prices import Price, PriceError, PriceKind
from trade_engine.sources import keep_and_list, keep_and_save, rebuild


@pytest.fixture(params=sorted(SOURCES))
def name(request: pytest.FixtureRequest) -> str:
    assert isinstance(request.param, str)
    return request.param


@pytest.fixture
def case(name: str) -> Case:
    assert name in CASES, f"Add {name} to source_cases.py, so these tests can run on it."
    return CASES[name]


@pytest.fixture
def source(case: Case) -> PriceSource:
    return case.open()


def fetch(
    source: PriceSource, instrument: Instrument, start: datetime, end: datetime
) -> list[Price]:
    responses = source.fetch(instrument, start, end)
    return [price for response in responses for price in source.read(response)]


def listed_options(source: PriceSource, share: Share, expiry: date) -> list[Option]:
    responses = source.list_options(share, expiry)
    return [option for response in responses for option in source.read_options(response)]


def test_it_is_registered_under_its_own_name(name: str, source: PriceSource) -> None:
    assert source.name == name
    assert type(source) is SOURCES[name]


def test_the_case_covers_everything_it_offers(case: Case, source: PriceSource) -> None:
    assert {type(instrument) for instrument in case.has_prices} == source.offers.instruments


def test_it_lists_what_it_has(case: Case, source: PriceSource) -> None:
    listed = list(source.list_instruments())
    assert len(listed) == len(set(listed))
    assert not any(isinstance(instrument, Option) for instrument in listed)
    assert {type(instrument) for instrument in listed} == source.offers.instruments - {Option}
    for instrument in case.has_prices:
        if isinstance(instrument, Option):
            assert instrument in listed_options(source, instrument.underlying, instrument.expiry)
        else:
            assert instrument in listed


def test_every_pool_has_its_details(source: PriceSource) -> None:
    described = list(source.describe_pools())
    pools = [each for each in source.list_instruments() if isinstance(each, Pool)]
    assert [details.pool for details in described] == pools
    assert {details.source for details in described} <= {source.name}


def test_it_lists_options_for_one_share_and_day(case: Case, source: PriceSource) -> None:
    for instrument in case.has_prices:
        if isinstance(instrument, Option):
            share, expiry = instrument.underlying, instrument.expiry
            options = listed_options(source, share, expiry)
            assert len(options) == len(set(options))
            assert {(option.underlying, option.expiry) for option in options} == {(share, expiry)}
            assert not listed_options(source, Share("NOSUCH"), expiry)


def test_it_says_what_it_can_be_asked_for(source: PriceSource) -> None:
    now = datetime.now(UTC)
    start, end = source.available(now)
    assert start < end <= now
    for instrument in source.list_instruments():
        assert fetch(source, instrument, end - timedelta(days=7), end)


def test_it_gives_only_the_prices_asked_for(case: Case, source: PriceSource) -> None:
    for instrument in case.has_prices:
        prices = fetch(source, instrument, case.start, case.end)
        assert prices
        assert {price.instrument for price in prices} == {instrument}
        assert {price.source for price in prices} == {source.name}
        assert {price.seconds for price in prices} == {60}
        assert all(case.start <= price.starts_at < case.end for price in prices)
        keys = {(price.starts_at, price.kind) for price in prices}
        assert len(keys) == len(prices)


def test_the_end_is_left_out_and_the_start_is_not(case: Case, source: PriceSource) -> None:
    """So two downloads side by side neither miss a minute nor repeat one."""
    for instrument in case.has_prices:
        whole = fetch(source, instrument, case.start, case.end)
        first = min(price.starts_at for price in whole)
        last = max(price.starts_at for price in whole)
        inside = fetch(source, instrument, first, last)
        assert {price.starts_at for price in whole} - {price.starts_at for price in inside} == {
            last
        }
        before = fetch(source, instrument, case.start, case.middle)
        after = fetch(source, instrument, case.middle, case.end)
        assert before
        assert after
        assert sorted(before + after, key=repr) == sorted(whole, key=repr)


def test_no_price_was_known_before_its_minute_ended(case: Case, source: PriceSource) -> None:
    """A minute still under way when the response came would have unfinished figures."""
    for instrument in case.has_prices:
        for original in source.fetch(instrument, case.start, case.end):
            for price in source.read(original):
                ended = price.starts_at + timedelta(seconds=price.seconds)
                assert ended <= price.known_at <= original.received_at


def test_it_gives_exactly_the_kinds_it_offers(case: Case, source: PriceSource) -> None:
    prices = [
        price
        for instrument in case.has_prices
        for price in fetch(source, instrument, case.start, case.end)
    ]
    assert {price.kind for price in prices} == source.offers.kinds
    has_bid_and_ask = any(price.bid is not None and price.ask is not None for price in prices)
    assert has_bid_and_ask == source.offers.bid_and_ask


def test_a_quiet_stretch_gives_no_prices(case: Case, source: PriceSource) -> None:
    for instrument in case.has_prices:
        assert fetch(source, instrument, *case.empty) == []


def test_requests_it_cannot_answer_are_refused_at_once(case: Case, source: PriceSource) -> None:
    instrument = case.has_prices[0]
    with pytest.raises(InstrumentError, match="no prices for"):
        source.fetch(case.not_offered, case.start, case.end)
    with pytest.raises(PriceError, match="time zone"):
        source.fetch(instrument, case.start.replace(tzinfo=None), case.end)
    with pytest.raises(PriceError, match="before the end"):
        source.fetch(instrument, case.end, case.start)
    with pytest.raises(PriceError, match="before the end"):
        source.fetch(instrument, case.start, case.start)


@pytest.mark.parametrize("body", [b"", b"not a response", b"\xff\xfe", b"{}", b"[[1]]"])
def test_a_response_it_cannot_use_is_refused(case: Case, source: PriceSource, body: bytes) -> None:
    original = Original(source=source.name, request="/", received_at=case.end, body=body)
    with pytest.raises(PriceError):
        list(source.read(original))
    with pytest.raises(PriceError):
        list(source.read_options(original))


def test_a_shortened_response_is_refused(case: Case, source: PriceSource) -> None:
    original = next(source.fetch(case.has_prices[0], case.start, case.end))
    half = Original(
        source=original.source,
        request=original.request,
        received_at=original.received_at,
        body=original.body[: len(original.body) // 2],
    )
    with pytest.raises(PriceError):
        list(source.read(half))


def test_prices_survive_being_saved_and_rebuilt(
    case: Case, source: PriceSource, database: psycopg.Connection
) -> None:
    store = open_store(os.environ)
    expected = {
        instrument: fetch(source, instrument, case.start, case.end)
        for instrument in case.has_prices
    }

    def stored(instrument: Instrument) -> list[Price]:
        return [
            price
            for kind in PriceKind
            for price in load_prices(
                database,
                instrument,
                source=source.name,
                start=case.start,
                end=case.end,
                kind=kind,
            )
        ]

    def check() -> None:
        for instrument, prices in expected.items():
            assert sorted(stored(instrument), key=repr) == sorted(prices, key=repr)

    for instrument in case.has_prices:
        if isinstance(instrument, Option):  # Kept with the prices, and a rebuild passes over it.
            share, expiry = instrument.underlying, instrument.expiry
            assert instrument in keep_and_list(store, source, share, expiry)
    for _ in range(2):  # The second time adds nothing.
        for instrument in case.has_prices:
            for original in source.fetch(instrument, case.start, case.end):
                keep_and_save(database, store, READERS[source.name], original)
        check()
    database.execute("DELETE FROM engine.price")
    [result] = rebuild(Databases(database, database), store, READERS, lambda _: False)
    assert result.refused == ()
    check()
