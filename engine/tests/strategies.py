"""Made-up instruments for tests. SYNTHETIC: none of these comes from a provider."""

from datetime import date
from decimal import Decimal

from hypothesis import strategies as st

from trade_engine.instruments import (
    Coin,
    CryptoPair,
    Instrument,
    Option,
    OptionType,
    Pool,
    Share,
    Token,
)

_hex = st.sampled_from("0123456789abcdefABCDEF")
_chain_ids = st.integers(min_value=1, max_value=10**12)
_currencies = st.from_regex(r"[A-Z0-9]{2,20}", fullmatch=True)


def _hex_text(length: int) -> st.SearchStrategy[str]:
    return st.text(_hex, min_size=length, max_size=length).map(lambda digits: "0x" + digits)


us_shares = st.from_regex(r"[A-Z]{1,6}", fullmatch=True).map(Share)

us_options = st.builds(
    Option,
    underlying=us_shares,
    expiry=st.dates(min_value=date(2000, 1, 1), max_value=date(2099, 12, 31)),
    strike=st.integers(min_value=1, max_value=99_999_999).map(lambda n: Decimal(n) / 1000),
    type=st.sampled_from(OptionType),
)

tokens = st.builds(Token, chain_id=_chain_ids, address=_hex_text(40))
pools = st.builds(Pool, chain_id=_chain_ids, address=_hex_text(40) | _hex_text(64))
pairs = (
    st.tuples(_currencies, _currencies)
    .filter(lambda pair: pair[0] != pair[1])
    .map(lambda pair: CryptoPair(*pair))
)

instruments: st.SearchStrategy[Instrument] = st.one_of(
    us_shares, us_options, pairs, st.builds(Coin, chain_id=_chain_ids), tokens, pools
)
