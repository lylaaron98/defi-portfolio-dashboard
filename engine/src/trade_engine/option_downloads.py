"""Chooses which past options to download: those near the share's price on the day they expire.

For each trading day in the last full months, that's the contracts expiring that day, at the strikes
nearest the share's opening price. Each one's last few trading days are downloaded. The strikes come
from the expiry day's own opening price, so a test on an earlier day must not take the choice of
strikes as something it could have known.
"""

from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import psycopg

from trade_engine.downloads import (
    DownloadError,
    Stored,
    Stretch,
    download,
    not_downloaded,
    start_downloading,
)
from trade_engine.instruments import Option, Share
from trade_engine.originals import OriginalStore
from trade_engine.price_source import PriceSource
from trade_engine.settings import SettingsError
from trade_engine.sources import keep_and_list

_NEW_YORK = ZoneInfo("America/New_York")
_CALL_AND_PUT = 2


@dataclass(frozen=True, slots=True)
class OptionChoice:
    """Which options to download, from the settings."""

    strikes: int = 20
    """How many strikes to take, nearest the opening price first."""
    sessions: int = 5
    """How many trading days to fetch for each contract, up to the day it expires."""
    months: int = 1
    """How many full months to go back."""


@dataclass(frozen=True, slots=True)
class Expiry:
    """One day's contracts on one share, and what to fetch for each."""

    day: date
    opening_price: Decimal
    stretch: Stretch


@dataclass(frozen=True, slots=True)
class Plan:
    share: Share
    expiries: tuple[Expiry, ...]
    """The ones not finished yet, oldest first."""
    finished: int
    requests: int
    """The most it can need: a list for each expiry, then one for each contract left."""


def load_choice(env: Mapping[str, str]) -> OptionChoice:
    usual = OptionChoice()
    return OptionChoice(
        strikes=_whole_number(env, "OPTION_STRIKES", usual.strikes),
        sessions=_whole_number(env, "OPTION_SESSIONS", usual.sessions),
        months=_whole_number(env, "OPTION_MONTHS", usual.months),
    )


def make_plan(
    shares: psycopg.Connection,
    options: psycopg.Connection,
    source: PriceSource,
    share: Share,
    choice: OptionChoice,
    now: datetime,
) -> Plan:
    """Work out what's left to download, using the share prices stored in `shares`."""
    if Option not in source.offers.instruments:
        raise DownloadError(f"{source.name} has no option prices.")
    first, last = _full_months(now, choice.months)
    earliest, latest = source.available(now)
    # Sessions before the first expiry can be in the month before. Twice the days, and ten more,
    # always hold enough trading days, whatever the weekends and holidays.
    before = first - timedelta(days=choice.sessions * 2 + 10)
    start, end = max(_midnight(before), earliest), min(_midnight(last), latest)
    if start >= end or _midnight(first) >= end:
        raise DownloadError(f"{source.name} has no prices for the last full month.")
    if not_downloaded(shares, source.name, share, start, end):
        raise DownloadError(
            f"The {share.symbol} share prices for these dates aren't all here, and they decide"
            " which strikes to take. Run `make download` first."
        )
    opened = _opening_prices(shares, source, share, start, end)
    days = sorted(opened)
    expiries = [
        Expiry(
            day,
            opened[day],
            (
                max(_midnight(days[max(0, number - choice.sessions + 1)]), earliest),
                _midnight(day + timedelta(days=1)),
            ),
        )
        for number, day in enumerate(days)
        if day >= first
    ]
    wanted = choice.strikes * _CALL_AND_PUT
    left: list[Expiry] = []
    requests = 0
    for expiry in expiries:
        done = _contracts_done(options, source, share, expiry)
        # Contracts are done nearest strike first, so this many are always the right ones.
        if done < wanted:
            left.append(expiry)
            requests += 1 + wanted - done
    return Plan(share, tuple(left), len(expiries) - len(left), requests)


def download_options(
    connection: psycopg.Connection,
    store: OriginalStore,
    source: PriceSource,
    plans: Sequence[Plan],
    choice: OptionChoice,
    say: Callable[[str], None],
) -> None:
    """Do what the plans have left. Nothing that's finished is asked for again."""
    start_downloading(connection, source)
    for plan in plans:
        for number, expiry in enumerate(plan.expiries, 1):
            listed = keep_and_list(store, source, plan.share, expiry.day)
            chosen = nearest(listed, expiry.opening_price, choice.strikes)
            received = 0
            for option in chosen:
                for stretch in not_downloaded(connection, source.name, option, *expiry.stretch):
                    received += download(connection, store, source, option, stretch)
            say(
                f"{plan.share.symbol} options expiring {expiry.day}: {number} of"
                f" {len(plan.expiries)}, {len(chosen)} contracts, {received:,} new prices."
            )


def nearest(options: Iterable[Option], price: Decimal, strikes: int) -> list[Option]:
    """The calls and puts at the strikes nearest `price`, nearest first."""

    def distance(strike: Decimal) -> tuple[Decimal, Decimal]:
        return abs(strike - price), strike

    options = list(options)
    chosen = set(sorted({option.strike for option in options}, key=distance)[:strikes])
    return sorted(
        (option for option in options if option.strike in chosen),
        key=lambda option: (*distance(option.strike), option.type),
    )


def stored_options(
    connection: psycopg.Connection, source: PriceSource, share: Share
) -> tuple[int, Stored]:
    """How many of a share's contracts have prices, and what those prices are."""
    row = connection.execute(
        "SELECT count(DISTINCT instrument_id), count(*), min(starts_at), max(starts_at)"
        " FROM engine.price JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE starts_with(name, %s) AND source = %s",
        (_prefix(share), source.name),
    ).fetchone()
    assert row is not None  # noqa: S101
    contracts, *rest = row
    return contracts, Stored(*rest)


def _full_months(now: datetime, months: int) -> tuple[date, date]:
    """From the first day of the earliest month up to, but not including, this month."""
    this_month = now.astimezone(_NEW_YORK).date().replace(day=1)
    year, month = divmod(this_month.year * 12 + this_month.month - 1 - months, 12)
    return date(year, month + 1, 1), this_month


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time(), _NEW_YORK).astimezone(UTC)


def _opening_prices(
    connection: psycopg.Connection,
    source: PriceSource,
    share: Share,
    start: datetime,
    end: datetime,
) -> dict[date, Decimal]:
    """The first price of each day's main session. A day without one had no trading."""
    rows = connection.execute(
        "SELECT DISTINCT ON (local::date) local::date, open FROM ("
        "  SELECT starts_at, open, starts_at AT TIME ZONE 'America/New_York' AS local"
        "  FROM engine.price JOIN engine.instrument ON instrument.id = instrument_id"
        "  WHERE name = %s AND source = %s AND kind = 'trade' AND seconds = 60"
        "    AND starts_at >= %s AND starts_at < %s"
        " ) AS minute WHERE local::time >= '09:30' AND local::time < '16:00'"
        " ORDER BY local::date, starts_at",
        (share.id, source.name, start, end),
    ).fetchall()
    return dict(rows)


def _contracts_done(
    connection: psycopg.Connection, source: PriceSource, share: Share, expiry: Expiry
) -> int:
    """How many contracts have the whole stretch, in one finished download."""
    row = connection.execute(
        "SELECT count(DISTINCT instrument_id) FROM engine.download"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE starts_with(name, %s) AND source = %s AND status = 'done'"
        " AND covers_from <= %s AND covers_to >= %s",
        (f"{_prefix(share)}{expiry.day}:", source.name, *expiry.stretch),
    ).fetchone()
    assert row is not None  # noqa: S101
    return int(row[0])


def _prefix(share: Share) -> str:
    """How the id of every option on this share starts."""
    return f"option:{share.market}:{share.symbol}:"


def _whole_number(env: Mapping[str, str], name: str, usual: int) -> int:
    text = env.get(name) or str(usual)
    if not (text.isascii() and text.isdigit() and 0 < int(text) <= 1000):
        raise SettingsError(f"{name} in .env needs a whole number from 1 to 1000, such as {usual}.")
    return int(text)
