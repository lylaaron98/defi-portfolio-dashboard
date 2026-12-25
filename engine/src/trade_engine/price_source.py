"""The one interface every price source follows, so that one can be swapped for another.

Each source has a folder in `adapters`, and nothing outside it knows which source is in use. The
shared tests in `tests/adapters/test_every_source.py` check what is promised here.
"""

from abc import ABC, abstractmethod
from collections.abc import Callable, Iterable, Iterator, Mapping
from dataclasses import dataclass
from datetime import date, datetime
from typing import ClassVar, Self

from trade_engine.instruments import Instrument, InstrumentError, Option, Share
from trade_engine.originals import Original
from trade_engine.pools import PoolDetails, PoolMinute
from trade_engine.prices import Price, PriceError, PriceKind

type Reader = Callable[[Original], Iterable[Price]]
"""Turns one stored response into prices. See `PriceSource.read`."""

type PoolReader = Callable[[Original], Iterable[PoolMinute]]
"""Turns one stored response into what a pool held. See `PriceSource.read_pools`."""


class SourceError(Exception):
    """A source refused a request or couldn't be reached. The message never holds a key."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Offers:
    """What a source can give."""

    instruments: frozenset[type[Instrument]]
    kinds: frozenset[PriceKind]
    seconds_a_request: float = 0
    """How far apart it takes requests, to say how long a download will need."""
    megabytes_a_day: int = 0
    """How much has to be fetched for each day, for a source with one big file a day that holds
    every instrument. It's then downloaded a day at a time, with every instrument, so each file is
    fetched once."""

    @property
    def bid_and_ask(self) -> bool:
        return not self.kinds.isdisjoint({PriceKind.QUOTE, PriceKind.INDICATIVE})


class PriceSource(ABC):
    name: ClassVar[str]
    """Stored with every price and original, so it can't change once either exists."""
    offers: ClassVar[Offers]
    credit: ClassVar[str] = ""
    """Who to thank wherever the app shows its prices, if it asks for that or deserves it."""

    @classmethod
    @abstractmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        """Get ready to fetch. Raises SettingsError if a setting it needs, such as a key, isn't
        there."""

    @abstractmethod
    def list_instruments(self) -> Iterable[Instrument]:
        """What the engine downloads from it. Options are too many to list at once, so they're
        left to `list_options`."""

    @classmethod
    def describe_pools(cls) -> Iterable[PoolDetails]:
        """What each pool in `list_instruments` holds and charges."""
        return ()

    @staticmethod
    def read_pools(original: Original) -> Iterable[PoolMinute]:
        """What a simple pool held in each minute of one stored response, if it says. The promises
        of `read` hold here too."""
        return ()

    @abstractmethod
    def available(self, now: datetime) -> tuple[datetime, datetime]:
        """The earliest start and latest end that `fetch` can be asked for at `now`."""

    @abstractmethod
    def list_options(self, share: Share, expiry: date) -> Iterator[Original]:
        """Ask for the options on one share that expire on one day, including days already past.

        Gives each response as it arrived, for `keep_and_list` to store and then read. Raises
        SourceError if the source won't answer.
        """

    @staticmethod
    @abstractmethod
    def read_options(original: Original) -> Iterable[Option]:
        """Turn one response from `list_options` into options, leaving out any the engine doesn't
        support. It raises PriceError for a response it can't use."""

    def fetch(self, instrument: Instrument, start: datetime, end: datetime) -> Iterator[Original]:
        """Ask for the minutes that start from `start` up to, but not including, `end`.

        Gives each response as it arrived, for `keep_and_save` to store and then read. A minute
        with no trades is left out, and so is one that hadn't ended when the response came.
        Raises SourceError if the source won't answer.
        """
        if type(instrument) not in self.offers.instruments:
            raise InstrumentError(f"{self.name} has no prices for {instrument.id}.")
        if start.utcoffset() is None or end.utcoffset() is None:
            raise PriceError("The start and end both need a time zone.")
        if start >= end:
            raise PriceError("The start has to be before the end.")
        return self._fetch(instrument, start, end)

    @abstractmethod
    def _fetch(self, instrument: Instrument, start: datetime, end: datetime) -> Iterator[Original]:
        """Do the work of `fetch`, once what was asked for has been checked."""

    @staticmethod
    @abstractmethod
    def read(original: Original) -> Iterable[Price]:
        """Turn one stored response into prices. One from `list_options` has none.

        It uses nothing but the response, so reading it again always gives the same prices. It
        raises PriceError for a response it can't use.
        """
