"""moomoo's codes: `SPY` for a share and `SPY280121C750000` for an option."""

from trade_engine.instruments import Instrument, InstrumentError, Option, Share
from trade_engine.option_symbols import to_option_symbol


def to_code(instrument: Instrument) -> str:
    match instrument:
        case Share(symbol=symbol, market="US"):
            return symbol
        case Option():
            # The industry's symbol, but without the spaces or the zeros before the strike.
            symbol = to_option_symbol(instrument)
            return symbol[:-8].replace(" ", "") + str(int(symbol[-8:]))
        case _:
            raise InstrumentError(f"moomoo has no code here for {instrument.id}.")
