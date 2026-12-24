from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from hypothesis import given
from strategies import instruments

from trade_engine.instruments import (
    Coin,
    CryptoPair,
    Instrument,
    InstrumentError,
    Option,
    OptionType,
    Pool,
    Share,
    Token,
    parse_id,
)

SPY = Share("SPY")
EXPIRY = date(2028, 1, 21)
ADDRESS_A = "0x" + "aB" * 20
ADDRESS_B = "0x" + "12" * 20


@given(instruments)
def test_an_id_gives_back_the_same_instrument(instrument: Instrument) -> None:
    assert parse_id(instrument.id) == instrument


@given(instruments, instruments)
def test_ids_match_only_when_the_instruments_do(first: Instrument, second: Instrument) -> None:
    assert (first.id == second.id) == (first == second)


@pytest.mark.parametrize(
    ("instrument", "expected"),
    [
        (SPY, "share:US:SPY"),
        (Share("BRK.B"), "share:US:BRK.B"),
        (
            Option(SPY, EXPIRY, Decimal("750.00"), OptionType.CALL),
            "option:US:SPY:2028-01-21:C:750",
        ),
        (
            Option(SPY, EXPIRY, Decimal("7.5"), OptionType.PUT),
            "option:US:SPY:2028-01-21:P:7.5",
        ),
        (CryptoPair("ETH", "USDT"), "pair:ETH:USDT"),
        (Coin(1), "coin:1"),
        (Token(1, ADDRESS_A), "token:1:" + ADDRESS_A.lower()),
        (Pool(8453, ADDRESS_A), "pool:8453:" + ADDRESS_A.lower()),
    ],
)
def test_ids_stay_as_they_are(instrument: Instrument, expected: str) -> None:
    # Stored prices depend on these, so changing one means changing the database too.
    assert instrument.id == expected


def test_a_strike_written_two_ways_is_one_contract() -> None:
    first = Option(SPY, EXPIRY, Decimal("750"), OptionType.CALL)
    second = Option(SPY, EXPIRY, Decimal("750.000"), OptionType.CALL)
    assert first == second
    assert hash(first) == hash(second)
    assert first.id == second.id


def test_an_address_in_any_case_is_one_token() -> None:
    assert Token(1, ADDRESS_A.lower()) == Token(1, "0x" + ADDRESS_A[2:].upper())


def test_tokens_that_share_a_symbol_are_told_apart() -> None:
    # The same token name is often used on several blockchains, and by copies on one.
    on_ethereum = Token(1, ADDRESS_A)
    assert on_ethereum != Token(8453, ADDRESS_A)
    assert on_ethereum != Token(1, ADDRESS_B)


def test_a_token_and_a_pool_at_one_address_differ() -> None:
    token: Instrument = Token(1, ADDRESS_A)
    pool: Instrument = Pool(1, ADDRESS_A)
    assert token != pool
    assert token.id != pool.id


@pytest.mark.parametrize("symbol", ["", "spy", "SPY ", "SPY\n", "O:SPY", "1X", "BRK.", "\uff33PY"])
def test_bad_share_symbols_are_refused(symbol: str) -> None:
    with pytest.raises(InstrumentError, match="share symbol"):
        Share(symbol)


@pytest.mark.parametrize("strike", ["0", "-5", "100000", "NaN", "Infinity", "1.0005"])
def test_bad_strikes_are_refused(strike: str) -> None:
    with pytest.raises(InstrumentError, match="Strike"):
        Option(SPY, EXPIRY, Decimal(strike), OptionType.CALL)


def test_an_expiry_with_a_time_is_refused() -> None:
    with pytest.raises(InstrumentError, match="without a time"):
        Option(SPY, datetime(2028, 1, 21, tzinfo=UTC), Decimal(750), OptionType.CALL)


@pytest.mark.parametrize("address", ["", "0x", "0x" + "a" * 39, "a" * 40, "0x" + "g" * 40])
def test_bad_addresses_are_refused(address: str) -> None:
    with pytest.raises(InstrumentError, match="token address"):
        Token(1, address)
    with pytest.raises(InstrumentError, match="pool address"):
        Pool(1, address)


def test_a_long_pool_key_is_only_for_pools() -> None:
    key = "0x" + "a" * 64
    assert Pool(1, key).address == key
    with pytest.raises(InstrumentError):
        Token(1, key)


def test_a_blockchain_number_must_be_positive() -> None:
    with pytest.raises(InstrumentError, match="blockchain number"):
        Coin(0)


def test_a_pair_needs_two_currencies() -> None:
    with pytest.raises(InstrumentError, match="two currencies"):
        CryptoPair("ETH", "ETH")


@pytest.mark.parametrize(
    "text",
    [
        "",
        "SPY",
        "share:SPY",
        "option:US:SPY:2028-01-21:C",
        "option:US:SPY:2028-02-30:C:750",
        "option:US:SPY:2028-01-21:X:750",
        "option:US:SPY:2028-01-21:C:abc",
        "option:US:SPY:20280121:C:750",
        "option:US:SPY:2028-01-21:C:750.00",
        "token:01:" + ADDRESS_B,
        "token:1:" + ADDRESS_A,
        "token:one:" + ADDRESS_B,
    ],
)
def test_bad_ids_are_refused(text: str) -> None:
    with pytest.raises(InstrumentError):
        parse_id(text)
