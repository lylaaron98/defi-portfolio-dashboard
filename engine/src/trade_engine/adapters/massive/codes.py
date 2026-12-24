"""Massive's codes: `SPY` for a share and `O:SPY280121C00750000` for an option."""

from trade_engine.instruments import Instrument, InstrumentError, Option, Share
from trade_engine.option_symbols import from_option_symbol, to_option_symbol

_OPTION_PREFIX = "O:"


def to_code(instrument: Instrument) -> str:
    match instrument:
        case Share(symbol=symbol, market="US"):
            return symbol
        case Option():
            return _OPTION_PREFIX + to_option_symbol(instrument).replace(" ", "")
        case _:
            raise InstrumentError(f"Massive has no code here for {instrument.id}.")


def from_code(code: str) -> Share | Option:
    if not code.startswith(_OPTION_PREFIX):
        return Share(code)
    symbol = code.removeprefix(_OPTION_PREFIX)
    if " " in symbol:
        raise InstrumentError(f"{code!r} isn't a Massive code, because it has a space in it.")
    return from_option_symbol(symbol)
