"""Chooses which past options to download, without using anything nobody knew yet.

For each expiry day in the last full months, it goes through the contracts' last few trading days.
On each one it takes the strikes nearest the share's opening price that morning, and downloads them
from that day until they expire. So which strikes are stored for a day never depends on where the
share went later. Downloading a chosen contract's earlier days too would give that away.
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
    """How many strikes to take each day, nearest that day's opening price first."""
    sessions: int = 5
    """How many trading days before each expiry to start from, counting the expiry day."""
    months: int = 1
    """How many full months to go back."""


@dataclass(frozen=True, slots=True)
class Opening:
    """The share's first price of a day's main session, and when that day starts."""

    starts_at: datetime
    price: Decimal


@dataclass(frozen=True, slots=True)
class Expiry:
    """The contracts on one share that expire on one day."""

    day: date
    openings: tuple[Opening, ...]
    """Each trading day to choose strikes on, oldest first. The last is the expiry day."""
    end: datetime


@dataclass(frozen=True, slots=True)
class Plan:
    share: Share
    expiries: tuple[Expiry, ...]
    """The ones not finished yet, oldest first."""
    finished: int
    requests: int
    """About how many it needs: a list for each expiry, then one for each contract left. The strikes
    aren't known until they're listed, so this takes them to be a dollar apart."""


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
            tuple(
                Opening(max(_midnight(session), earliest), opened[session])
                for session in days[max(0, number - choice.sessions + 1) : number + 1]
            ),
            _midnight(day + timedelta(days=1)),
        )
        for number, day in enumerate(days)
        if day >= first
    ]
    left: list[Expiry] = []
    requests = 0
    for expiry in expiries:
        if not _is_finished(options, source, share, expiry.day, choice):
            left.append(expiry)
            contracts = _likely_contracts(expiry, choice)
            requests += 1 + max(0, contracts - _contracts_done(options, source, share, expiry))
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
            chosen = choose(listed, expiry.openings, choice.strikes)
            received = 0
            for option, start in chosen.items():
                for stretch in not_downloaded(connection, source.name, option, start, expiry.end):
                    received += download(connection, store, source, option, stretch)
            _finish(connection, source, plan.share, expiry.day, choice)
            say(
                f"{plan.share.symbol} options expiring {expiry.day}: {number} of"
                f" {len(plan.expiries)}, {len(chosen)} contracts, {received:,} new prices."
            )


def choose(
    options: Iterable[Option], openings: Iterable[Opening], strikes: int
) -> dict[Option, datetime]:
    """Each contract to download and when to start it, on the first day that picks its strike."""
    options = sorted(options, key=lambda option: (option.strike, option.type))
    first = _first_picked({option.strike for option in options}, openings, strikes)
    chosen = [option for option in options if option.strike in first]
    # The order is kept, so the earliest day's strikes are downloaded first.
    chosen.sort(key=lambda option: first[option.strike])
    return {option: first[option.strike] for option in chosen}


def _first_picked(
    listed: Iterable[Decimal], openings: Iterable[Opening], strikes: int
) -> dict[Decimal, datetime]:
    """The strikes nearest each opening price, with the first day that picks each one."""
    listed = sorted(listed)
    first: dict[Decimal, datetime] = {}
    for opening in openings:
        # Two strikes as near as each other go to the lower one, because it's first in the list.
        near = sorted(listed, key=lambda strike: abs(strike - opening.price))[:strikes]
        for strike in near:
            first.setdefault(strike, opening.starts_at)
    return first


def _likely_contracts(expiry: Expiry, choice: OptionChoice) -> int:
    prices = [int(opening.price) for opening in expiry.openings]
    listed = range(min(prices) - choice.strikes, max(prices) + choice.strikes + 1)
    picked = _first_picked(map(Decimal, listed), expiry.openings, choice.strikes)
    return len(picked) * _CALL_AND_PUT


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


def _is_finished(
    connection: psycopg.Connection,
    source: PriceSource,
    share: Share,
    day: date,
    choice: OptionChoice,
) -> bool:
    """Whether everything expiring on `day` was finished, with these settings or wider ones."""
    row = connection.execute(
        "SELECT EXISTS (SELECT FROM engine.download"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE starts_with(name, %s) AND source = %s"
        " AND all_strikes >= %s AND all_sessions >= %s)",
        (f"{_prefix(share)}{day}:", source.name, choice.strikes, choice.sessions),
    ).fetchone()
    return row == (True,)


def _finish(
    connection: psycopg.Connection,
    source: PriceSource,
    share: Share,
    day: date,
    choice: OptionChoice,
) -> None:
    """Note on its latest download that everything expiring on `day` is finished."""
    connection.execute(
        "UPDATE engine.download SET all_strikes = %s, all_sessions = %s WHERE id ="
        " (SELECT max(download.id) FROM engine.download"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE starts_with(name, %s) AND source = %s AND status = 'done')",
        (choice.strikes, choice.sessions, f"{_prefix(share)}{day}:", source.name),
    )


def _contracts_done(
    connection: psycopg.Connection, source: PriceSource, share: Share, expiry: Expiry
) -> int:
    """How many contracts have a finished download up to their expiry, for the estimate only."""
    row = connection.execute(
        "SELECT count(DISTINCT instrument_id) FROM engine.download"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE starts_with(name, %s) AND source = %s AND status = 'done' AND covers_to >= %s",
        (f"{_prefix(share)}{expiry.day}:", source.name, expiry.end),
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
