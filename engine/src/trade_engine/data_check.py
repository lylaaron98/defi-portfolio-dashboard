"""Checks stored prices one day at a time: what's missing, what can't be right, what looks odd.

Every missing minute gets a reason or is marked unexplained. A minute in which nobody traded is
normal for an option, and for a share outside its main session, but only if its download finished.
"""

from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from decimal import Decimal
from enum import StrEnum
from functools import cache, lru_cache, partial
from itertools import groupby, zip_longest
from zoneinfo import ZoneInfo

import psycopg

from trade_engine.database import Databases
from trade_engine.instruments import CryptoPair, Instrument, Option, OptionType, Share, parse_id
from trade_engine.market_hours import (
    Hours,
    Session,
    all_hours,
    closes_early,
    previous_session,
    session_on,
)
from trade_engine.price_store import load_prices
from trade_engine.prices import Price

_MINUTE = timedelta(minutes=1)
_DAY = timedelta(days=1)
_NEW_YORK = ZoneInfo("America/New_York")

# These are busy enough to trade in every minute of their main session. Others can go quiet.
_ALWAYS_TRADES = (Share, CryptoPair)

# How far a price can move before it's worth a look. An option is measured against its share.
_JUMP_IN_A_DAY = Decimal("0.01")
_JUMP_BETWEEN_DAYS = Decimal("0.10")
_OPTION_JUMP = Decimal("0.005")

# How far outside its own high and low a minute's average can be before it's listed.
_AVERAGE_OUT = Decimal("0.001")

# A price this far from both its neighbours is a mistake, because no real one comes back so exactly.
_STRAY = Decimal("0.10")


class Kind(StrEnum):
    UNEXPLAINED = "missing, unexplained"
    NOT_DOWNLOADED = "missing, not downloaded"
    NO_TRADES = "missing, no trades"
    IMPOSSIBLE = "impossible price"
    CLOSED = "price while the market is closed"
    ODD = "worth a look"
    AVERAGE = "average outside its high and low"


# A real market can jump, so an odd price alone doesn't rule a day out.
_RULES_A_DAY_OUT = frozenset({Kind.UNEXPLAINED, Kind.NOT_DOWNLOADED, Kind.IMPOSSIBLE, Kind.CLOSED})


@dataclass(frozen=True, slots=True)
class Finding:
    """Something about one minute, or about a run of minutes with the same reason."""

    kind: Kind
    starts_at: datetime
    minutes: int
    reason: str


@dataclass(frozen=True, slots=True)
class DayReport:
    instrument: Instrument
    day: date
    session: Session | None
    """None when the market was closed all day, so there should be no prices."""
    expected: int
    """How many minutes the market was open for, including outside the main session."""
    stored: int
    high: Decimal | None
    low: Decimal | None
    close: Decimal | None
    """The main session's own figures."""
    notes: tuple[str, ...]
    findings: tuple[Finding, ...]

    @property
    def skip(self) -> bool:
        """Whether a test should leave this day out."""
        return any(finding.kind in _RULES_A_DAY_OUT for finding in self.findings)

    def minutes(self, kind: Kind) -> int:
        return sum(finding.minutes for finding in self.findings if finding.kind is kind)


@dataclass(frozen=True, slots=True)
class Downloads:
    """What was asked for, and which parts of it finished."""

    start: datetime
    end: datetime
    done: tuple[Hours, ...] = ()
    problems: tuple[tuple[datetime, datetime, str], ...] = ()

    def why_missing(self, moment: datetime) -> str | None:
        """Why a minute was never received, or None if its download finished."""
        if any(start <= moment < end for start, end in self.done):
            return None
        for start, end, problem in self.problems:
            if start <= moment < end:
                return f"The download failed. {problem}"
        return "No download of this time has finished."


def time_zone(instrument: Instrument) -> tzinfo:
    """The one its days are counted in."""
    return _NEW_YORK if isinstance(instrument, Share | Option) else UTC


def instruments_checked(
    connection: psycopg.Connection, source: str, *, options: bool
) -> list[Instrument]:
    """Everything one database has prices or downloads for from this source."""
    rows = connection.execute(
        "SELECT name FROM engine.instrument WHERE"
        " EXISTS (SELECT FROM engine.download WHERE instrument_id = instrument.id"
        "  AND source = %(source)s)"
        " OR EXISTS (SELECT FROM engine.price WHERE instrument_id = instrument.id"
        "  AND source = %(source)s)"
        " ORDER BY name",
        {"source": source},
    ).fetchall()
    found = (parse_id(name) for (name,) in rows)
    return [instrument for instrument in found if isinstance(instrument, Option) == options]


def stored_days(
    connection: psycopg.Connection, instruments: Sequence[Instrument], source: str
) -> tuple[date, date] | None:
    """The first and last day with a price for any of these, or None if there are none."""
    if not instruments:
        return None
    row = connection.execute(
        "SELECT min(starts_at), max(starts_at) FROM engine.price"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE name = ANY(%s) AND source = %s AND kind = 'trade' AND seconds = 60",
        ([instrument.id for instrument in instruments], source),
    ).fetchone()
    if row is None or row[0] is None:
        return None
    zone = time_zone(instruments[0])
    first, last = (moment.astimezone(zone).date() for moment in row)
    return first, last


def check_prices(connection: psycopg.Connection, source: str) -> Iterator[DayReport]:
    """Every day of everything but options, which need their share's prices too."""
    for instrument in instruments_checked(connection, source, options=False):
        yield from check_instrument(connection, source, instrument)


def check_options(databases: Databases, source: str) -> Iterator[DayReport]:
    """Every day of every option, held up against its share's prices at the same minute."""
    if databases.options is None:
        return
    connection = databases.options

    @lru_cache(maxsize=16)
    def share_prices(share: Share, day: date) -> SharePrices:
        start = _midnight(day, _NEW_YORK)
        found = load_prices(databases.main, share, source=source, start=start, end=start + _DAY)
        return {price.starts_at: price for price in found}

    @cache
    def days_answered(share: Share) -> frozenset[date]:
        return _days_with_options(connection, source, share)

    for option in instruments_checked(connection, source, options=True):
        assert isinstance(option, Option)  # noqa: S101
        yield from check_instrument(
            connection,
            source,
            option,
            share_prices=partial(share_prices, option.underlying),
            days_answered=days_answered(option.underlying),
        )


type SharePrices = Mapping[datetime, Price]


def check_instrument(
    connection: psycopg.Connection,
    source: str,
    instrument: Instrument,
    *,
    share_prices: Callable[[date], SharePrices] = lambda _: {},
    days_answered: frozenset[date] | None = None,
) -> Iterator[DayReport]:
    """Every day from the first one asked for to the last, oldest first."""
    for report, _ in checked_days(
        connection, source, instrument, share_prices=share_prices, days_answered=days_answered
    ):
        yield report


def checked_days(
    connection: psycopg.Connection,
    source: str,
    instrument: Instrument,
    *,
    share_prices: Callable[[date], SharePrices] = lambda _: {},
    days_answered: frozenset[date] | None = None,
    only: tuple[date, date] | None = None,
) -> Iterator[tuple[DayReport, Sequence[Price]]]:
    """Every day with its prices, oldest first, so that using them needn't read them again.

    `only` is the first and last day to go through, when not every day is needed.

    `days_answered` are the days the source gave a price for any option on the same share. On any
    other day, silence says nothing about whether this one traded.
    """
    downloads = find_downloads(connection, source, instrument)
    if downloads is None:
        return
    zone = time_zone(instrument)
    if only:
        # Overnight trading that belongs to the first day begins the evening before.
        start = max(downloads.start, _midnight(only[0] - _DAY, zone))
        end = min(downloads.end, _midnight(only[1] + _DAY, zone))
        if start >= end:
            return
        downloads = replace(downloads, start=start, end=end)
    prices = _by_day(instrument, _load(connection, source, instrument, downloads), zone)
    waiting = next(prices, None)
    previous: Price | None = None
    day = downloads.start.astimezone(zone).date()
    # The last moment itself isn't included, so a download that ends at midnight adds no day.
    last = (downloads.end - _MINUTE).astimezone(zone).date()
    while day <= last or waiting:
        found: list[Price] = []
        if waiting and waiting[0] == day:
            found = waiting[1]
            waiting = next(prices, None)
        report = check_day(
            instrument,
            day,
            found,
            downloads,
            previous=previous,
            share_prices=share_prices(day) if found else {},
            answered=days_answered is None or day in days_answered,
        )
        if (found or report.expected) and (only is None or only[0] <= day <= only[1]):
            yield report, found
        previous = found[-1] if found else previous
        day += _DAY


def check_day(
    instrument: Instrument,
    day: date,
    prices: Sequence[Price],
    downloads: Downloads,
    *,
    previous: Price | None = None,
    share_prices: SharePrices | None = None,
    answered: bool = True,
) -> DayReport:
    """Check one day's prices, given in order. `previous` is the last one before them."""
    session = session_on(instrument, day)
    hours = all_hours(instrument, session) if session else ()
    findings: list[Finding] = []
    expected = 0
    stored = {price.starts_at for price in prices}
    missing: list[tuple[datetime, Kind, str]] = []
    for moment in _minutes(hours, downloads):
        expected += 1
        if moment not in stored:
            missing.append((moment, *_why(instrument, session, moment, downloads, answered)))
    findings += _runs(missing)
    closed = [
        (price.starts_at, *_why_closed(price.starts_at, hours))
        for price in prices
        if not any(start <= price.starts_at < end for start, end in hours)
    ]
    findings += _runs(closed)
    for price, following in zip_longest(prices, prices[1:]):
        if previous and following and _is_stray(price, previous, following):
            reason = "Far from the prices just before and after, which agree with each other."
            findings.append(Finding(Kind.IMPOSSIBLE, price.starts_at, 1, reason))
            continue
        problems = list(_check_price(price, previous, share_prices or {}, time_zone(instrument)))
        findings += problems
        # The next price is compared with the last one that could be right.
        if not any(problem.kind is Kind.IMPOSSIBLE for problem in problems):
            previous = price
    main = [
        price for price in prices if session and session.opens <= price.starts_at < session.closes
    ]
    return DayReport(
        instrument=instrument,
        day=day,
        session=session,
        expected=expected,
        stored=len(prices),
        high=max((price.high for price in main if price.high is not None), default=None),
        low=min((price.low for price in main if price.low is not None), default=None),
        close=main[-1].close if main else None,
        notes=_notes(instrument, session),
        findings=tuple(sorted(findings, key=lambda finding: finding.starts_at)),
    )


def find_downloads(
    connection: psycopg.Connection, source: str, instrument: Instrument
) -> Downloads | None:
    """What was asked for, or None if nothing was and nothing is stored."""
    rows = connection.execute(
        "SELECT status, covers_from, covers_to, problem FROM engine.download"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE name = %s AND source = %s AND seconds = 60 ORDER BY download.id DESC",
        (instrument.id, source),
    ).fetchall()
    ends = connection.execute(
        "SELECT min(starts_at), max(starts_at) FROM engine.price"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE name = %s AND source = %s AND seconds = 60",
        (instrument.id, source),
    ).fetchone()
    assert ends is not None  # noqa: S101
    first, last = ends
    starts = [start for _, start, _, _ in rows] + ([first] if first else [])
    stops = [end for _, _, end, _ in rows] + ([last + _MINUTE] if last else [])
    if not starts:
        return None
    return Downloads(
        start=min(starts),
        end=max(stops),
        done=tuple(_joined((start, end) for status, start, end, _ in rows if status == "done")),
        problems=tuple(
            (start, end, problem or "It hasn't finished yet.")
            for status, start, end, problem in rows
            if status != "done"
        ),
    )


def _joined(stretches: Iterable[Hours]) -> list[Hours]:
    """The same time, in as few stretches as possible."""
    joined: list[Hours] = []
    for start, end in sorted(stretches):
        if joined and start <= joined[-1][1]:
            joined[-1] = joined[-1][0], max(end, joined[-1][1])
        else:
            joined.append((start, end))
    return joined


def _load(
    connection: psycopg.Connection, source: str, instrument: Instrument, downloads: Downloads
) -> Iterator[Price]:
    """A month at a time, because two years by the minute takes a lot of memory."""
    start = downloads.start
    while start < downloads.end:
        end = min(start + 31 * _DAY, downloads.end)
        yield from load_prices(connection, instrument, source=source, start=start, end=end)
        start = end


def _by_day(
    instrument: Instrument, prices: Iterable[Price], zone: tzinfo
) -> Iterator[tuple[date, list[Price]]]:
    """Overnight trading belongs to the next day. A price at an impossible time keeps its date."""

    @lru_cache(maxsize=4)
    def hours(day: date) -> tuple[Hours, ...]:
        session = session_on(instrument, day)
        return all_hours(instrument, session) if session else ()

    def day_of(price: Price) -> date:
        day = price.starts_at.astimezone(zone).date()
        tomorrow = day + _DAY
        overnight = any(start <= price.starts_at < end for start, end in hours(tomorrow))
        return tomorrow if overnight else day

    for day, found in groupby(prices, day_of):
        yield day, list(found)


def _days_with_options(
    connection: psycopg.Connection, source: str, share: Share
) -> frozenset[date]:
    rows = connection.execute(
        "SELECT DISTINCT (starts_at AT TIME ZONE 'America/New_York')::date FROM engine.price"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE starts_with(name, %s) AND source = %s",
        (f"option:{share.market}:{share.symbol}:", source),
    ).fetchall()
    return frozenset(day for (day,) in rows)


def _minutes(hours: Iterable[Hours], downloads: Downloads) -> Iterator[datetime]:
    """Every minute the market was open for, within what was asked for."""
    for start, end in hours:
        moment, end = max(start, downloads.start), min(end, downloads.end)
        while moment < end:
            yield moment
            moment += _MINUTE


def _why(
    instrument: Instrument,
    session: Session | None,
    moment: datetime,
    downloads: Downloads,
    answered: bool,
) -> tuple[Kind, str]:
    if problem := downloads.why_missing(moment):
        return Kind.NOT_DOWNLOADED, problem
    if not answered:
        return (
            Kind.UNEXPLAINED,
            "The download finished, but gave no prices this day for any option on this share.",
        )
    if not isinstance(instrument, _ALWAYS_TRADES):
        return Kind.NO_TRADES, "The download finished, and nobody traded it."
    if session and session.opens <= moment < session.closes:
        return Kind.UNEXPLAINED, "The download finished, but this trades in every minute."
    return Kind.NO_TRADES, "Nobody traded, which is normal outside the main session."


def _why_closed(moment: datetime, hours: Sequence[Hours]) -> tuple[Kind, str]:
    if any(moment == end for _, end in hours):
        return Kind.ODD, "Trading had just ended, so it may be a trade that was reported late."
    return Kind.CLOSED, "Nothing trades at this time, so the clock may be wrong."


def _runs(minutes: Iterable[tuple[datetime, Kind, str]]) -> Iterator[Finding]:
    """Join minutes that follow each other and have the same reason."""
    run: Finding | None = None
    for moment, kind, reason in minutes:
        if (
            run
            and (run.kind, run.reason) == (kind, reason)
            and moment == run.starts_at + run.minutes * _MINUTE
        ):
            run = replace(run, minutes=run.minutes + 1)
            continue
        if run:
            yield run
        run = Finding(kind, moment, 1, reason)
    if run:
        yield run


def _check_price(
    price: Price, previous: Price | None, share_prices: SharePrices, zone: tzinfo
) -> Iterator[Finding]:
    """`Price` already refuses some mistakes, such as a high below the low, when it's downloaded."""
    if price.open is None or price.high is None or price.low is None or price.close is None:
        return
    share = share_prices.get(price.starts_at)
    if problem := _impossible(price, share):
        yield Finding(Kind.IMPOSSIBLE, price.starts_at, 1, problem)
        return
    if not isinstance(price.instrument, Option) and price.average is not None:
        out = max(price.low - price.average, price.average - price.high)
        if out > price.close * _AVERAGE_OUT:
            reason = f"Its average is {out / price.close:.1%} outside, so VWAP leaves it out."
            yield Finding(Kind.AVERAGE, price.starts_at, 1, reason)
    was = previous.close if previous and previous.close else None
    same_day = not previous or _date(previous, zone) == _date(price, zone)
    if not isinstance(price.instrument, Option):
        limit = _JUMP_IN_A_DAY if same_day else _JUMP_BETWEEN_DAYS
        low, high = min(price.low, was or price.low), max(price.high, was or price.high)
        if high / low - 1 > limit:
            since = "" if same_day else " since the day before"
            reason = f"It moved {high / low - 1:.1%}{since}."
            ends = sorted((price.open, price.close))
            if max(price.high / ends[1], ends[0] / price.low) - 1 > limit:
                reason += " It didn't stay there, so it may be one mistaken trade."
            yield Finding(Kind.ODD, price.starts_at, 1, reason)
        return
    before = share_prices.get(previous.starts_at) if previous and same_day else None
    if not share or not share.high or not share.low:
        return
    low, high = price.low, price.high
    share_low, share_high = share.low, share.high
    if was and before and before.high and before.low:
        low, high = min(low, was), max(high, was)
        share_low, share_high = min(share_low, before.low), max(share_high, before.high)
    if high - low > share_high - share_low + share.high * _OPTION_JUMP:
        yield Finding(
            Kind.ODD,
            price.starts_at,
            1,
            f"It moved {high - low}, when its share moved {share_high - share_low}.",
        )
    worth = _worth_now(price.instrument, share.low, share.high)
    if worth - price.high > share.high * _OPTION_JUMP:
        yield Finding(
            Kind.ODD,
            price.starts_at,
            1,
            f"It sold for {price.high} at most, when using it was worth at least {worth}.",
        )


def _is_stray(price: Price, before: Price, after: Price) -> bool:
    """Whether one minute stands alone. An option's price can do that, so it's never called one."""
    if isinstance(price.instrument, Option) or not (
        price.high and price.low and before.close and after.open
    ):
        return False
    low, high = sorted((before.close, after.open))
    return high / low - 1 <= _JUMP_IN_A_DAY and (
        price.high / high - 1 > _STRAY or 1 - price.low / low > _STRAY
    )


def _impossible(price: Price, share: Price | None) -> str | None:
    assert price.high is not None  # noqa: S101
    if price.low == 0:
        return "A trade at a price of 0."
    if price.volume == 0 or price.trades == 0:
        return "A price with nothing traded."
    match price.instrument:
        case Option(type=OptionType.PUT, strike=strike) if price.high > strike:
            return f"A put at {price.high}, above its strike of {strike}."
        case Option(type=OptionType.CALL) if share and share.high and price.high > share.high:
            return f"A call at {price.high}, above its share's price of {share.high}."
    return None


def _worth_now(option: Option, share_low: Decimal, share_high: Decimal) -> Decimal:
    """The least it could fetch by using it at once, whatever the share did in that minute."""
    call = option.type is OptionType.CALL
    return share_low - option.strike if call else option.strike - share_high


def _notes(instrument: Instrument, session: Session | None) -> tuple[str, ...]:
    if session is None:
        return ("The market was closed.",)
    zone = time_zone(instrument)
    notes = []
    if closes_early(instrument, session):
        notes.append(f"Early close at {session.closes.astimezone(zone):%H:%M}.")
    before = previous_session(instrument, session.day)
    if before and before.opens.time() != session.opens.time():
        notes.append(
            f"The clocks changed: it opened at {session.opens:%H:%M} UTC, not {before.opens:%H:%M}."
        )
    return tuple(notes)


def _date(price: Price, zone: tzinfo) -> date:
    return price.starts_at.astimezone(zone).date()


def _midnight(day: date, zone: tzinfo) -> datetime:
    return datetime.combine(day, time(), zone).astimezone(UTC)
