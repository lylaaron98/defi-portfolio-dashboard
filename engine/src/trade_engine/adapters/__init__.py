"""Everything that knows about an outside provider. Nothing else in the engine does."""

from collections.abc import Mapping

from trade_engine.adapters.aws_blockchain import AwsBlockchainSource
from trade_engine.adapters.binance import BinanceSource
from trade_engine.adapters.crypto_com_app import CryptoComApp
from trade_engine.adapters.edgar import Edgar
from trade_engine.adapters.federal_reserve import FederalReserve
from trade_engine.adapters.headline_feeds import NEWS_SITES
from trade_engine.adapters.labor_statistics import LaborStatistics
from trade_engine.adapters.massive import MassiveSource
from trade_engine.adapters.moomoo import MoomooLive
from trade_engine.adapters.nautilus import NautilusSimulator
from trade_engine.adapters.publicnode import PublicNode
from trade_engine.adapters.sample import SampleSource
from trade_engine.adapters.telegram import Telegram
from trade_engine.alerts import AlertChannel
from trade_engine.exchanges import ExchangeSource
from trade_engine.groups import GroupSource
from trade_engine.headlines import HeadlineSource
from trade_engine.live import LiveSource
from trade_engine.news import NewsSource
from trade_engine.price_source import PoolReader, PriceSource, Reader
from trade_engine.settings import SettingsError
from trade_engine.simulator import Simulator
from trade_engine.wallets import WalletSource

PRICE_SOURCE = "PRICE_SOURCE"
LIVE_SOURCE = "LIVE_SOURCE"

MADE_UP_SOURCE = SampleSource.name
"""Always there, for trying something that has to run without real prices."""

# A new source is added here, and nowhere else outside its own folder.
SOURCES: Mapping[str, type[PriceSource]] = {
    source.name: source
    for source in (AwsBlockchainSource, BinanceSource, MassiveSource, SampleSource)
}

# The same for live prices, which are only shown and never stored.
LIVE_SOURCES: Mapping[str, type[LiveSource]] = {source.name: source for source in (MoomooLive,)}

# Official news. Each one is used if its settings are there.
NEWS_SOURCES: tuple[type[NewsSource], ...] = (FederalReserve, LaborStatistics, Edgar)

# Lists of headlines, which are shown and never used by a rule or sent as an alert.
HEADLINE_SOURCES: tuple[HeadlineSource, ...] = NEWS_SITES

ALERTS: type[AlertChannel] = Telegram

# What reads the balances of a public wallet address. Another one can take its place here.
WALLETS: type[WalletSource] = PublicNode

# Exchanges the owner can show balances from. Each one is used if its key is there.
EXCHANGES: tuple[type[ExchangeSource], ...] = (CryptoComApp,)

# What tests trading rules. Another one that follows `Simulator` can take its place here.
SIMULATOR: type[Simulator] = NautilusSimulator

# One for each source whose originals the engine can read, whichever source is chosen.
READERS: Mapping[str, Reader] = {name: source.read for name, source in SOURCES.items()}
POOL_READERS: Mapping[str, PoolReader] = {
    name: source.read_pools for name, source in SOURCES.items()
}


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


def group_source() -> type[GroupSource]:
    """What reads the owner's chat groups. Its library is slow, so it's loaded when needed."""
    from trade_engine.adapters.telegram.groups import TelegramGroups

    return TelegramGroups
