"""Mistakes planted in the sample file, for the data check to find. Every price is SYNTHETIC."""

import csv
import os
from collections.abc import Callable, Iterator, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import psycopg
import pytest

from trade_engine import __main__ as commands
from trade_engine.adapters import sample
from trade_engine.adapters.sample import SampleSource
from trade_engine.data_check import (
    DayReport,
    Downloads,
    Kind,
    check_day,
    check_options,
    check_prices,
)
from trade_engine.data_report import report_files, report_folder
from trade_engine.database import Databases, connect
from trade_engine.downloads import download
from trade_engine.instruments import CryptoPair, Instrument, Option, OptionType, Share
from trade_engine.originals import open_store
from trade_engine.prices import Price, PriceError, PriceKind

SPY = Share("SPY")
CALL = Option(SPY, date(2026, 1, 7), Decimal(100), OptionType.CALL)
PUT = Option(SPY, date(2026, 1, 7), Decimal(100), OptionType.PUT)
START, END = datetime(2026, 1, 4, 5, tzinfo=UTC), datetime(2026, 1, 8, 1, tzinfo=UTC)
LINES = sample._lines()

type Plant = Callable[[dict[str, str]], None]
"""Changes the sample's rows, held by instrument and minute."""
type Found = list[tuple[Kind, str, int]]


def at(text: str, instrument: Instrument = SPY) -> str:
    return f"{instrument.id},2026-01-{text}Z"


def row(low: str, high: str, volume: str = "10") -> str:
    return f"{low},{high},{low},{low},{volume},{low},5"


def without_a_minute(rows: dict[str, str]) -> None:
    del rows[at("05T16:00")]


@pytest.fixture
def plant(monkeypatch: pytest.MonkeyPatch) -> Callable[[Plant], None]:
    def change(plant: Plant) -> None:
        rows = {",".join(line.split(",")[:2]): line.split(",", 2)[2] for line in LINES}
        plant(rows)
        lines = tuple(f"{key},{rows[key]}" for key in sorted(rows))
        monkeypatch.setattr(sample, "_lines", lambda: lines)

    return change


@pytest.fixture
def committed(database: psycopg.Connection) -> Iterator[psycopg.Connection]:
    with connect(os.environ) as connection:
        connection.autocommit = True
        yield connection
        connection.execute("TRUNCATE engine.price, engine.download, engine.instrument CASCADE")


def fetch(
    connection: psycopg.Connection,
    *instruments: Instrument,
    start: datetime = START,
    end: datetime = END,
) -> None:
    for instrument in instruments:
        download(connection, open_store(os.environ), SampleSource(), instrument, (start, end))


def by_day(reports: Iterator[DayReport]) -> dict[int, DayReport]:
    return {report.day.day: report for report in reports}


def problems(report: DayReport) -> Found:
    return [
        (finding.kind, f"{finding.starts_at:%H:%M}", finding.minutes)
        for finding in report.findings
        if finding.kind is not Kind.NO_TRADES
    ]


def test_the_sample_itself_has_no_problems(committed: psycopg.Connection) -> None:
    options = [
        option
        for day in (6, 7)
        for original in SampleSource().list_options(SPY, date(2026, 1, day))
        for option in SampleSource.read_options(original)
    ]
    fetch(committed, SPY, *options, start=datetime(2026, 1, 5, 5, tzinfo=UTC))
    shares = by_day(check_prices(committed, "sample"))
    assert list(shares) == [5, 6, 7]
    assert not any(report.skip or problems(report) for report in shares.values())
    checked = list(check_options(Databases(committed, committed), "sample"))
    assert {report.instrument for report in checked} == set(options)
    assert [found for report in checked for found in problems(report)] == []


def test_every_planted_mistake_in_a_share_is_found(
    committed: psycopg.Connection, plant: Callable[[Plant], None]
) -> None:
    def mistakes(rows: dict[str, str]) -> None:
        rows[at("04T18:00")] = row("100", "100")  # A Sunday.
        for minute in ("16:00", "16:01", "16:02", "20:59"):
            del rows[at(f"05T{minute}")]
        rows[at("05T18:00")] = row("1000", "1001")  # The decimal point has moved.
        rows[at("05T19:00")] = row("100", "104")
        rows[at("05T19:30")] = "100,100,100,100,10,100.2,5"
        rows[at("06T15:00")] = row("0", "100")
        rows[at("06T15:30")] = row("100", "100", volume="0")
        for key in [
            key for key in rows if key.startswith(at("07T")[:-1]) and key >= at("07T19:00")
        ]:
            del rows[key]

    plant(mistakes)
    fetch(committed, SPY)
    found = by_day(check_prices(committed, "sample"))
    assert {day: problems(report) for day, report in found.items()} == {
        4: [(Kind.CLOSED, "18:00", 1)],
        5: [
            (Kind.UNEXPLAINED, "16:00", 3),
            (Kind.IMPOSSIBLE, "18:00", 1),
            (Kind.ODD, "19:00", 1),
            (Kind.AVERAGE, "19:30", 1),
            (Kind.UNEXPLAINED, "20:59", 1),
        ],
        6: [(Kind.IMPOSSIBLE, "15:00", 1), (Kind.IMPOSSIBLE, "15:30", 1)],
        7: [(Kind.UNEXPLAINED, "19:00", 120)],
    }
    assert all(report.skip for report in found.values())


def test_a_clock_that_is_an_hour_out_is_found(
    committed: psycopg.Connection, plant: Callable[[Plant], None]
) -> None:
    def an_hour_late(rows: dict[str, str]) -> None:
        for key in sorted((key for key in rows if key.startswith(at("06T")[:-1])), reverse=True):
            name, moment = key.split(",")
            later = datetime.fromisoformat(moment) + timedelta(hours=1)
            rows[f"{name},{later:%Y-%m-%dT%H:%MZ}"] = rows.pop(key)

    plant(an_hour_late)
    fetch(committed, SPY)
    found = by_day(check_prices(committed, "sample"))
    assert problems(found[6]) == [(Kind.UNEXPLAINED, "14:30", 60)]


def test_a_refused_answer_shows_as_not_downloaded(
    committed: psycopg.Connection, plant: Callable[[Plant], None]
) -> None:
    plant(lambda rows: rows.update({at("06T15:00"): "100,99,100,100,10,100,5"}))
    middle = datetime(2026, 1, 6, 5, tzinfo=UTC)
    fetch(committed, SPY, end=middle)
    with pytest.raises(PriceError):
        fetch(committed, SPY, start=middle)
    found = by_day(check_prices(committed, "sample"))
    assert not found[5].skip
    for day in (6, 7):
        assert found[day].skip
        assert found[day].stored == 0
        assert {finding.kind for finding in found[day].findings} == {Kind.NOT_DOWNLOADED}
        assert "high and low" in found[day].findings[0].reason


def test_every_missing_minute_has_one_reason(
    committed: psycopg.Connection, plant: Callable[[Plant], None]
) -> None:
    plant(without_a_minute)
    fetch(committed, SPY, CALL)
    reports = [
        *check_prices(committed, "sample"),
        *check_options(Databases(committed, committed), "sample"),
    ]
    assert len(reports) == 6
    missing = (Kind.UNEXPLAINED, Kind.NOT_DOWNLOADED, Kind.NO_TRADES)
    for report in reports:
        assert sum(report.minutes(kind) for kind in missing) == report.expected - report.stored
        assert all(finding.reason for finding in report.findings)


def test_a_quiet_option_is_not_a_failed_download(committed: psycopg.Connection) -> None:
    fetch(committed, SPY, CALL)
    # This one was asked for, but the answer never came.
    committed.execute("INSERT INTO engine.instrument (name) VALUES (%s)", (PUT.id,))
    committed.execute(
        "INSERT INTO engine.download (source, instrument_id, seconds, covers_from, covers_to,"
        " status, finished_at, problem)"
        " SELECT 'sample', id, 60, %s, %s, 'failed', now(), 'It broke.'"
        " FROM engine.instrument WHERE name = %s",
        (START, END, PUT.id),
    )
    reports = list(check_options(Databases(committed, committed), "sample"))
    quiet = [report for report in reports if report.instrument == CALL]
    failed = [report for report in reports if report.instrument == PUT]
    assert quiet and failed
    for report in quiet:
        assert not report.skip
        assert report.minutes(Kind.NO_TRADES) == report.expected - report.stored > 0
    for report in failed:
        assert report.skip
        assert [finding.reason for finding in report.findings] == ["The download failed. It broke."]


def test_silence_from_every_option_is_unexplained(
    committed: psycopg.Connection, plant: Callable[[Plant], None]
) -> None:
    def no_options_on_the_sixth(rows: dict[str, str]) -> None:
        for key in [key for key in rows if key.startswith("option") and ",2026-01-06" in key]:
            del rows[key]

    plant(no_options_on_the_sixth)
    fetch(committed, SPY, CALL)
    found = by_day(check_options(Databases(committed, committed), "sample"))
    assert {day: report.skip for day, report in found.items()} == {5: False, 6: True, 7: False}
    assert found[6].minutes(Kind.UNEXPLAINED) == found[6].expected


def test_every_planted_mistake_in_an_option_is_found(
    committed: psycopg.Connection, plant: Callable[[Plant], None]
) -> None:
    def mistakes(rows: dict[str, str]) -> None:
        for key in [key for key in rows if key.startswith("option")]:
            del rows[key]
        rows[at("05T15:00", CALL)] = row("1.00", "1.10")
        rows[at("05T15:10", CALL)] = row("10.00", "11.00")  # The decimal point has moved.
        rows[at("06T15:00", CALL)] = row("150", "150")
        rows[at("06T21:20", CALL)] = row("1.00", "1.00")  # After even these options have closed.
        rows[at("05T15:00", PUT)] = row("100.50", "100.50")

    plant(mistakes)
    fetch(committed, SPY, CALL, PUT)
    reports = list(check_options(Databases(committed, committed), "sample"))
    calls = by_day(report for report in reports if report.instrument == CALL)
    puts = by_day(report for report in reports if report.instrument == PUT)
    assert problems(calls[5]) == [(Kind.ODD, "15:10", 1)]
    assert problems(calls[6]) == [(Kind.IMPOSSIBLE, "15:00", 1), (Kind.CLOSED, "21:20", 1)]
    assert problems(puts[5]) == [(Kind.IMPOSSIBLE, "15:00", 1)]


# These need no database.


def price(
    instrument: Instrument, starts_at: datetime, low: str = "100", high: str | None = None
) -> Price:
    return Price(
        instrument=instrument,
        source="sample",
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + timedelta(minutes=1),
        open=Decimal(low),
        high=Decimal(high or low),
        low=Decimal(low),
        close=Decimal(low),
        volume=Decimal(10),
    )


def every_minute(instrument: Instrument, start: datetime, minutes: int) -> list[Price]:
    return [price(instrument, start + timedelta(minutes=minute)) for minute in range(minutes)]


def check(
    instrument: Instrument,
    day: date,
    prices: Sequence[Price],
    shares: Mapping[datetime, Price] | None = None,
    previous: Price | None = None,
) -> DayReport:
    start = datetime(day.year, day.month, day.day, tzinfo=UTC) - timedelta(days=1)
    end = start + timedelta(days=3)
    return check_day(
        instrument,
        day,
        prices,
        Downloads(start, end, done=((start, end),)),
        share_prices=shares,
        previous=previous,
    )


def test_an_early_close_leaves_no_gap() -> None:
    report = check(
        SPY, date(2026, 11, 27), every_minute(SPY, datetime(2026, 11, 27, 14, 30, tzinfo=UTC), 210)
    )
    assert not report.skip
    assert report.notes == ("Early close at 13:00.",)


@pytest.mark.parametrize(
    ("day", "opens", "note"),
    [
        (date(2026, 3, 6), datetime(2026, 3, 6, 14, 30, tzinfo=UTC), ()),
        (
            date(2026, 3, 9),
            datetime(2026, 3, 9, 13, 30, tzinfo=UTC),
            ("The clocks changed: it opened at 13:30 UTC, not 14:30.",),
        ),
        (
            date(2026, 11, 2),
            datetime(2026, 11, 2, 14, 30, tzinfo=UTC),
            ("The clocks changed: it opened at 14:30 UTC, not 13:30.",),
        ),
    ],
)
def test_a_clock_change_moves_the_session(day: date, opens: datetime, note: Sequence[str]) -> None:
    report = check(SPY, day, every_minute(SPY, opens, 390))
    assert report.notes == note
    assert not report.skip
    late = check(SPY, day, every_minute(SPY, opens + timedelta(hours=1), 390))
    assert late.minutes(Kind.UNEXPLAINED) == 60


def test_crypto_has_to_have_every_minute_of_every_day() -> None:
    pair = CryptoPair("ETH", "USDT")
    christmas = datetime(2026, 12, 25, tzinfo=UTC)
    whole = every_minute(pair, christmas, 24 * 60)
    assert check(pair, christmas.date(), whole).findings == ()
    gap = check(pair, christmas.date(), whole[:100] + whole[105:])
    assert problems(gap) == [(Kind.UNEXPLAINED, "01:40", 5)]


@pytest.mark.parametrize(("next_price", "odd"), [("105", False), ("50", True)])
def test_a_split_shows_as_a_jump_between_days(next_price: str, odd: bool) -> None:
    opens = datetime(2026, 1, 6, 14, 30, tzinfo=UTC)
    before = price(SPY, datetime(2026, 1, 5, 20, 59, tzinfo=UTC))
    report = check(SPY, opens.date(), [price(SPY, opens, next_price)], previous=before)
    assert (report.minutes(Kind.ODD) == 1) == odd


@pytest.mark.parametrize(("minute", "kind", "skip"), [(0, Kind.ODD, False), (1, Kind.CLOSED, True)])
def test_one_price_just_after_the_end_is_not_a_wrong_clock(
    minute: int, kind: Kind, skip: bool
) -> None:
    whole = every_minute(SPY, datetime(2026, 1, 5, 14, 30, tzinfo=UTC), 390)
    late = price(SPY, datetime(2026, 1, 6, 1, minute, tzinfo=UTC))
    report = check(SPY, date(2026, 1, 5), [*whole, late])
    assert problems(report) == [(kind, f"01:0{minute}", 1)]
    assert report.skip == skip


def test_a_move_that_does_not_stay_says_so() -> None:
    opens = datetime(2026, 1, 6, 14, 30, tzinfo=UTC)
    report = check(SPY, opens.date(), [price(SPY, opens, "100", "103")])
    [reason] = [finding.reason for finding in report.findings if finding.kind is Kind.ODD]
    assert reason == "It moved 3.0%. It didn't stay there, so it may be one mistaken trade."


def test_a_large_move_that_stays_is_only_worth_a_look() -> None:
    opens = datetime(2026, 1, 6, 14, 30, tzinfo=UTC)
    prices = [price(SPY, opens + timedelta(minutes=minute), "100") for minute in range(3)]
    fallen = [price(SPY, opens + timedelta(minutes=minute), "80") for minute in range(3, 6)]
    assert problems(check(SPY, opens.date(), prices + fallen))[-1][0] is not Kind.IMPOSSIBLE
    back = [price(SPY, opens + timedelta(minutes=minute), "100") for minute in range(4, 6)]
    found = problems(check(SPY, opens.date(), prices + fallen[:1] + back))
    assert (Kind.IMPOSSIBLE, "14:33", 1) in found
    assert Kind.ODD not in {kind for kind, *_ in found}


def test_an_option_can_jump_when_its_share_does() -> None:
    first = datetime(2026, 1, 5, 15, tzinfo=UTC)
    second = first + timedelta(minutes=5)
    calls = [price(CALL, first, "1"), price(CALL, second, "6")]
    moved = {first: price(SPY, first, "100"), second: price(SPY, second, "105")}
    still = {first: price(SPY, first, "100"), second: price(SPY, second, "100")}
    assert problems(check(CALL, first.date(), calls, moved)) == []
    assert problems(check(CALL, first.date(), calls, still)) == [(Kind.ODD, "15:05", 1)]


def test_an_option_sold_for_less_than_using_it_is_worth_a_look() -> None:
    moment = datetime(2026, 1, 5, 15, tzinfo=UTC)
    share = {moment: price(SPY, moment, "110")}
    assert problems(check(CALL, moment.date(), [price(CALL, moment, "2")], share)) == [
        (Kind.ODD, "15:00", 1)
    ]


def test_the_commands_write_what_they_found(
    committed: psycopg.Connection,
    plant: Callable[[Plant], None],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setenv("PRICE_SOURCE", "sample")
    assert commands.main(["check-prices"]) == 1
    assert "No prices from sample are stored" in capsys.readouterr().out
    plant(without_a_minute)
    fetch(committed, SPY, CALL)
    assert commands.main(["check-prices"]) == 0
    shown = capsys.readouterr().out
    assert "1 days to leave out of tests" not in shown
    assert "1 day to leave out of tests:\n    2026-01-05: 1 missing, unexplained" in shown
    # Only good days are offered for comparing.
    assert "share:US:SPY    2026-01-07" in shown
    assert "share:US:SPY    2026-01-05" not in shown
    folder = report_folder(os.environ, "sample")
    days, findings = report_files(folder, "prices")
    with days.open(encoding="utf-8") as file:
        assert [row["skip in tests"] for row in csv.DictReader(file)] == ["yes", "no", "no"]
    with findings.open(encoding="utf-8") as file:
        unexplained = [row for row in csv.DictReader(file) if row["what"] == Kind.UNEXPLAINED]
    assert [(row["from"], row["minutes"]) for row in unexplained] == [("2026-01-05 11:00", "1")]
    assert commands.main(["check-options"]) == 0
    assert "options on SPY: 2026-01-05 to 2026-01-07" in capsys.readouterr().out
    # The reports hold the source's prices, so they go with it.
    monkeypatch.setattr("builtins.input", lambda _: "sample")
    assert commands.main(["delete-source", "sample"]) == 0
    assert not folder.exists()
