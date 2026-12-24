"""Everything that knows about an outside provider. Nothing else in the engine does."""

from collections.abc import Mapping

from trade_engine.adapters.massive import MassiveSource
from trade_engine.adapters.sample import SampleSource
from trade_engine.price_source import PriceSource, Reader
from trade_engine.settings import SettingsError

PRICE_SOURCE = "PRICE_SOURCE"

# A new source is added here, and nowhere else outside its own folder.
SOURCES: Mapping[str, type[PriceSource]] = {
    source.name: source for source in (MassiveSource, SampleSource)
}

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
