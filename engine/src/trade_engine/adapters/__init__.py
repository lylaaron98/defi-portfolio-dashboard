"""Everything that knows about an outside provider. Nothing else in the engine does."""

from collections.abc import Mapping

from trade_engine.adapters.massive import MassiveSource
from trade_engine.adapters.moomoo import MoomooLive
from trade_engine.adapters.sample import SampleSource
from trade_engine.live import LiveSource
from trade_engine.price_source import PriceSource, Reader
from trade_engine.settings import SettingsError

PRICE_SOURCE = "PRICE_SOURCE"
LIVE_SOURCE = "LIVE_SOURCE"

MADE_UP_SOURCE = SampleSource.name
"""Always there, for trying something that has to run without real prices."""

# A new source is added here, and nowhere else outside its own folder.
SOURCES: Mapping[str, type[PriceSource]] = {
    source.name: source for source in (MassiveSource, SampleSource)
}

# The same for live prices, which are only shown and never stored.
LIVE_SOURCES: Mapping[str, type[LiveSource]] = {source.name: source for source in (MoomooLive,)}

# One for each source whose originals the engine can read, whichever source is chosen.
READERS: Mapping[str, Reader] = {name: source.read for name, source in SOURCES.items()}


def chosen_source(env: Mapping[str, str]) -> type[PriceSource]:
    """The source named by `PRICE_SOURCE`. None is assumed, so made-up prices can't slip in."""
    source = SOURCES.get(env.get(PRICE_SOURCE, ""))
    if source is None:
        # The value isn't repeated, in case something private was pasted here by mistake.
        raise SettingsError(f"Set {PRICE_SOURCE} in .env to one of: {', '.join(sorted(SOURCES))}.")
    return source


def open_source(env: Mapping[str, str]) -> PriceSource:
    return chosen_source(env).from_settings(env)


def chosen_live_source(env: Mapping[str, str]) -> type[LiveSource]:
    source = LIVE_SOURCES.get(env.get(LIVE_SOURCE, ""))
    if source is None:
        names = ", ".join(sorted(LIVE_SOURCES))
        raise SettingsError(f"Set {LIVE_SOURCE} in .env to one of: {names}.")
    return source


def open_live_source(env: Mapping[str, str]) -> LiveSource:
    return chosen_live_source(env).from_settings(env)
