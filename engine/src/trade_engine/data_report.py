"""Shows what the data check found: a summary on screen, and everything in two spreadsheets.

The spreadsheets hold real prices, so they stay in the data folder, which git ignores, and go when
their source is deleted.
"""

import csv
import shutil
from collections import Counter
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

from trade_engine.data_check import DayReport, Kind, time_zone
from trade_engine.instruments import Option
from trade_engine.originals import data_folder
from trade_engine.prices import check_source

_DAYS_HEADING = (
    "instrument",
    "day",
    "skip in tests",
    "opens",
    "closes",
    "minutes open",
    "minutes stored",
    *Kind,
    "notes",
)
_FINDINGS_HEADING = ("instrument", "day", "from", "to", "time zone", "minutes", "what", "why")
_MINUTE = timedelta(minutes=1)
_DAYS_SHOWN = 20
_DAYS_TO_COMPARE = 3


@dataclass(slots=True)
class Summary:
    """The totals for one instrument, or for all the options on one share."""

    instruments: set[str] = field(default_factory=set)
    first: date | None = None
    last: date | None = None
    days: int = 0
    expected: int = 0
    stored: int = 0
    minutes: Counter[Kind] = field(default_factory=Counter)
    skipped: dict[date, Counter[Kind]] = field(default_factory=dict)
    recent: list[DayReport] = field(default_factory=list)
    """The last few good days, newest first, to compare with another chart."""

    def add(self, report: DayReport) -> None:
        self.instruments.add(report.instrument.id)
        self.first = min(self.first or report.day, report.day)
        self.last = max(self.last or report.day, report.day)
        self.days += 1
        self.expected += report.expected
        self.stored += report.stored
        found = Counter({kind: report.minutes(kind) for kind in Kind if report.minutes(kind)})
        self.minutes += found
        if report.skip:
            self.skipped[report.day] = self.skipped.get(report.day, Counter()) + found
        elif report.high is not None and not isinstance(report.instrument, Option):
            self.recent = [report, *self.recent][:_DAYS_TO_COMPARE]


def report_folder(env: Mapping[str, str], source: str) -> Path:
    check_source(source)
    return data_folder(env) / "reports" / source


def delete_reports(env: Mapping[str, str], source: str) -> None:
    folder = report_folder(env, source)
    if folder.exists():
        shutil.rmtree(folder)


def write_report(folder: Path, name: str, reports: Iterable[DayReport]) -> dict[str, Summary]:
    """Write `name` by day and by finding, and add up each share, or all the options on it."""
    summaries: dict[str, Summary] = {}
    folder.mkdir(parents=True, exist_ok=True)
    files = report_files(folder, name)
    # They only replace the last report once they're complete, so half of one can't be mistaken
    # for a whole one.
    partial = [file.with_suffix(".partial") for file in files]
    days_file, findings_file = partial
    with (
        days_file.open("w", newline="", encoding="utf-8") as by_day,
        findings_file.open("w", newline="", encoding="utf-8") as by_finding,
    ):
        days, findings = csv.writer(by_day), csv.writer(by_finding)
        days.writerow(_DAYS_HEADING)
        findings.writerow(_FINDINGS_HEADING)
        for report in reports:
            days.writerow(_day_row(report))
            findings.writerows(_finding_rows(report))
            summaries.setdefault(_group(report), Summary()).add(report)
    for unfinished, file in zip(partial, files, strict=True):
        unfinished.replace(file)
    return summaries


def report_files(folder: Path, name: str) -> tuple[Path, Path]:
    return folder / f"{name}-by-day.csv", folder / f"{name}-findings.csv"


def describe(name: str, summary: Summary) -> Iterator[str]:
    """The lines to show for one share, or for all the options on it."""
    contracts = len(summary.instruments)
    many = f", {contracts:,} contracts" if name.startswith("options") else ""
    yield f"{name}: {summary.first} to {summary.last}, {summary.days:,} days checked{many}."
    yield f"  {summary.stored:,} minutes stored, of {summary.expected:,} the market was open for."
    for kind in Kind:
        if summary.minutes[kind]:
            yield f"  {summary.minutes[kind]:,} minutes: {kind}."
    if not summary.skipped:
        yield "  No day needs to be left out of tests."
        return
    count = len(summary.skipped)
    yield f"  {count:,} {'day' if count == 1 else 'days'} to leave out of tests:"
    for day, found in sorted(summary.skipped.items())[:_DAYS_SHOWN]:
        what = ", ".join(f"{minutes:,} {kind}" for kind, minutes in found.items())
        yield f"    {day}: {what}"
    if (more := count - _DAYS_SHOWN) > 0:
        yield f"    and {more:,} more, in the spreadsheet."


def comparison(name: str, summary: Summary) -> Iterator[str]:
    """A small table to hold up against another chart's daily candles."""
    for report in summary.recent:
        high, low, close = (f"{value:.2f}" for value in (report.high, report.low, report.close))
        yield f"  {name:<15} {report.day}  {high:>9}  {low:>9}  {close:>9}"


def _group(report: DayReport) -> str:
    instrument = report.instrument
    if isinstance(instrument, Option):
        return f"options on {instrument.underlying.symbol}"
    return instrument.id


def _day_row(report: DayReport) -> list[object]:
    session = report.session
    zone = time_zone(report.instrument)
    return [
        report.instrument.id,
        report.day,
        "yes" if report.skip else "no",
        f"{session.opens.astimezone(zone):%H:%M}" if session else "",
        f"{session.closes.astimezone(zone):%H:%M}" if session else "",
        report.expected,
        report.stored,
        *(report.minutes(kind) for kind in Kind),
        " ".join(report.notes),
    ]


def _finding_rows(report: DayReport) -> Iterator[list[object]]:
    zone = time_zone(report.instrument)
    for finding in report.findings:
        last = finding.starts_at + (finding.minutes - 1) * _MINUTE
        yield [
            report.instrument.id,
            report.day,
            f"{finding.starts_at.astimezone(zone):%Y-%m-%d %H:%M}",
            f"{last.astimezone(zone):%Y-%m-%d %H:%M}",
            str(zone),
            finding.minutes,
            finding.kind,
            finding.reason,
        ]
