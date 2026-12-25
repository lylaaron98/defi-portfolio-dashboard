"""A share's stored option prices, one day at a time, and which contract a rule's answer means."""

from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, time, timedelta
from functools import cache
from typing import Protocol
from zoneinfo import ZoneInfo

from trade_engine.data_check import Downloads, check_day, find_downloads, instruments_checked
from trade_engine.database import Databases
from trade_engine.instruments import Option, OptionType, Share
from trade_engine.market_hours import session_on
from trade_engine.price_store import load_many, load_prices
from trade_engine.prices import Price
from trade_engine.rule import BuyOption

_NEW_YORK = ZoneInfo("America/New_York")

type OptionMinutes = Mapping[datetime, Mapping[Option, Price]]
"""Every contract that traded in a minute, by when the minute began."""


class OptionPrices(Protocol):
    def on(self, day: date) -> OptionMinutes:
        """One day's trades in the main session. The asker mustn't look at a later minute early."""


class StoredOptions:
    """The options on one share from one source, without any contract's day that has a mistake.

    A day is far too big to keep them all, so only the last one asked for is kept.
    """

    def __init__(self, databases: Databases, source: str, share: Share) -> None:
        self.left_out: set[tuple[Option, date]] = set()
        """Each contract's day that `data_check` found something wrong with."""
        self._shares = databases.main
        self._options = databases.options
        self._source = source
        self._share = share
        self._last: tuple[date, OptionMinutes] | None = None
        self._downloads = cache(self._find_downloads)
        found = (
            instruments_checked(self._options, source, options=True)
            if self._options is not None
            else []
        )
        self._contracts = [
            option for option in found if isinstance(option, Option) and option.underlying == share
        ]

    def days(self) -> tuple[date, date] | None:
        """The first and last day with any prices, or None if there are none."""
        if self._options is None or not self._contracts:
            return None
        row = self._options.execute(
            "SELECT min(starts_at), max(starts_at) FROM engine.price"
            " JOIN engine.instrument ON instrument.id = instrument_id"
            " WHERE name = ANY(%s) AND source = %s AND kind = 'trade' AND seconds = 60",
            ([option.id for option in self._contracts], self._source),
        ).fetchone()
        assert row is not None  # noqa: S101
        first, last = row
        if first is None:
            return None
        return first.astimezone(_NEW_YORK).date(), last.astimezone(_NEW_YORK).date()

    def on(self, day: date) -> OptionMinutes:
        if self._last is None or self._last[0] != day:
            self._last = day, self._load(day)
        return self._last[1]

    def _load(self, day: date) -> OptionMinutes:
        session = session_on(self._share, day)
        if self._options is None or session is None:
            return {}
        start, end = _midnight(day), _midnight(day + timedelta(days=1))
        wanted = [option for option in self._contracts if option.expiry >= day]
        found = load_many(self._options, wanted, source=self._source, start=start, end=end)
        if not found:
            return {}
        shares = {
            price.starts_at: price
            for price in load_prices(
                self._shares, self._share, source=self._source, start=start, end=end
            )
        }
        minutes: dict[datetime, dict[Option, Price]] = {}
        for option, prices in found.items():
            assert isinstance(option, Option)  # noqa: S101
            report = check_day(option, day, prices, self._downloads(option), share_prices=shares)
            if report.skip:
                self.left_out.add((option, day))
                continue
            for price in prices:
                if session.opens <= price.starts_at < session.closes:
                    minutes.setdefault(price.starts_at, {})[option] = price
        return minutes

    def _find_downloads(self, option: Option) -> Downloads:
        assert self._options is not None  # noqa: S101
        downloads = find_downloads(self._options, self._source, option)
        assert downloads is not None  # noqa: S101 - it has prices
        return downloads


def pick(wanted: BuyOption, share: Price, day: date, traded: Iterable[Option]) -> Option | None:
    """The contract a rule's answer means, out of those that had `traded` by then."""
    assert share.close is not None  # noqa: S101
    fits = [
        option
        for option in traded
        if option.type is wanted.type
        and option.expiry >= day
        and (option.expiry - day).days >= wanted.days
    ]
    if not fits:
        return None
    expiry = min(option.expiry for option in fits)
    away = wanted.distance if wanted.type is OptionType.CALL else -wanted.distance
    target = share.close + away
    nearest = min(
        (option for option in fits if option.expiry == expiry),
        key=lambda option: (abs(option.strike - target), option.strike),
    )
    return nearest if abs(nearest.strike - target) <= wanted.within else None


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time(), _NEW_YORK).astimezone(UTC)
