from datetime import date
from decimal import Decimal

import pytest
from hypothesis import given, settings
from strategies import us_options, us_shares

from trade_engine.adapters.massive.codes import from_code, to_code
from trade_engine.instruments import CryptoPair, InstrumentError, Option, OptionType, Share
from trade_engine.option_symbols import from_option_symbol, to_option_symbol

SPY_CALL = Option(Share("SPY"), date(2028, 1, 21), Decimal(750), OptionType.CALL)


def test_a_known_code_reads_as_the_right_contract() -> None:
    assert from_code("O:SPY280121C00750000") == SPY_CALL
    assert to_code(SPY_CALL) == "O:SPY280121C00750000"


@settings(max_examples=1000)
@given(us_options)
def test_option_codes_survive_a_round_trip(option: Option) -> None:
    code = to_code(option)
    assert from_code(code) == option
    assert to_code(from_code(code)) == code


@given(us_shares)
def test_share_codes_survive_a_round_trip(share: Share) -> None:
    assert from_code(to_code(share)) == share


@given(us_options)
def test_the_industry_symbol_and_massives_code_agree(option: Option) -> None:
    padded = to_option_symbol(option)
    assert len(padded) == 21
    assert from_option_symbol(padded) == from_code(to_code(option))


@pytest.mark.parametrize(
    ("code", "message"),
    [
        ("", "share symbol"),
        ("O:", "option symbol"),
        ("O:SPY", "option symbol"),
        ("O:SPY280121X00750000", "option symbol"),
        ("O:SPY280121C0075000", "option symbol"),
        ("O:SPY280121C00750000\n", "option symbol"),
        ("O:TOOLONG280121C00750000", "option symbol"),
        ("O:SPY280230C00750000", "doesn't exist"),
        ("O:SPY280121C00000000", "Strike"),
        ("O:SPY1280121C00750000", "split or merger"),
        ("O:SPY   280121C00750000", "space"),
        ("X:ETHUSD", "share symbol"),
    ],
)
def test_bad_codes_are_refused_with_the_reason(code: str, message: str) -> None:
    with pytest.raises(InstrumentError, match=message):
        from_code(code)


def test_half_padded_symbols_are_refused() -> None:
    with pytest.raises(InstrumentError, match="option symbol"):
        from_option_symbol("SPY 280121C00750000")


def test_instruments_massive_cannot_name_are_refused() -> None:
    with pytest.raises(InstrumentError, match="Massive has no code"):
        to_code(CryptoPair("ETH", "USDT"))
    with pytest.raises(InstrumentError, match="Massive has no code"):
        to_code(Share("VOD", market="GB"))


def test_an_option_on_a_share_class_is_not_guessed() -> None:
    option = Option(Share("BRK.B"), date(2028, 1, 21), Decimal(500), OptionType.PUT)
    with pytest.raises(InstrumentError, match="no standard option symbol"):
        to_code(option)
