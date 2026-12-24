"""The one interface every live price source follows.

Live prices are for looking at. They aren't stored, and no trading rule sees them, because a rule
only works on finished minutes. See `Price` for those.
"""

from abc import ABC, abstractmethod
from collections.abc import Callable, Generator, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import ClassVar, Self

from trade_engine.instruments import Instrument


class LiveError(Exception):
    """Live prices stopped, or never started. The message says what to do about it."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Quote:
    """The latest known about one instrument. A part that hasn't arrived yet is None."""

    instrument: Instrument
    last: Decimal | None = None
    last_at: datetime | None = None
    """When the last trade happened, which can be long ago for a quiet option."""
    bid: Decimal | None = None
    bid_size: Decimal | None = None
    ask: Decimal | None = None
    ask_size: Decimal | None = None


class LiveSource(ABC):
    name: ClassVar[str]

    @classmethod
    @abstractmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        """Get ready to connect. Raises SettingsError if a setting or the sign-in is missing."""

    @classmethod
    @abstractmethod
    def sign_in(cls, env: Mapping[str, str], say: Callable[[str], None]) -> None:
        """Let the owner approve reading prices, and keep that approval outside the repository.

        It must refuse an approval that also allows trading or reading an account.
        """

    @abstractmethod
    def watch(self, instruments: Sequence[Instrument]) -> Generator[Quote]:
        """Give an instrument's quote each time it changes, until the caller stops.

        Raises LiveError when prices can no longer be trusted to be current, so an old price is
        never left looking like a live one. Closing the generator closes the connection.
        """
