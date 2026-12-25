"""Filings by the companies the owner chose, from the US regulator's own service.

It says its company lists change within about a second of a filing being released, and also that
filings often take one to three minutes to reach its site. The delay measured here is from the time
it accepted the filing.
"""

import json
import re
from collections.abc import Mapping, Sequence
from datetime import datetime, time
from typing import Any, ClassVar, Self

from trade_engine.adapters.public_web import PublicWeb, contact
from trade_engine.news import NEW_YORK, Kind, NewsError, NewsItem, NewsSource
from trade_engine.originals import Original
from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

COMPANIES = "NEWS_COMPANIES"
_MOST = 40
_NAMES = "https://www.sec.gov/files/company_tickers.json"
_LIST = "https://data.sec.gov/submissions/CIK{}.json"
_TICKER = re.compile(r"[A-Z0-9]{1,6}(-[A-Z0-9]{1,3})?")

# Only these are news. Insiders' trades and a bank's daily note offerings would bury them.
_FORMS = {
    "8-K": "event report",
    "10-Q": "quarterly report",
    "10-K": "annual report",
    "6-K": "report from a company outside the US",
    "20-F": "annual report",
    "40-F": "annual report",
    "NT 10-Q": "late notice for a quarterly report",
    "NT 10-K": "late notice for an annual report",
    "S-1": "plan to sell new shares",
    "S-4": "merger or exchange offer",
    "425": "message about a merger",
    "SC TO-T": "offer to buy the company",
    "SC 13D": "a holder with over 5% that may seek influence",
    "SCHEDULE 13D": "a holder with over 5% that may seek influence",
    "DEF 14A": "shareholder meeting papers",
    # Usually an old bond, so it mustn't read as if the company itself is leaving.
    "25-NSE": "one of its shares or bonds leaves an exchange",
}
_EVENTS = {
    "1.01": "a major agreement",
    "1.02": "the end of a major agreement",
    "1.03": "bankruptcy",
    "1.05": "a major cybersecurity incident",
    "2.01": "a completed purchase or sale",
    "2.02": "results",
    "2.03": "new debt",
    "2.04": "debt due early",
    "2.05": "restructuring costs",
    "2.06": "a write-down",
    "3.01": "a listing problem",
    "3.02": "shares sold privately",
    "3.03": "changed shareholder rights",
    "4.01": "a change of auditor",
    "4.02": "past accounts that can't be relied on",
    "5.01": "a change of control",
    "5.02": "a change of directors or top managers",
    "5.03": "changed company rules",
    "5.07": "shareholder votes",
    "7.01": "information for investors",
    "8.01": "other events",
}


class Edgar(NewsSource):
    name: ClassVar[str] = "sec-edgar"
    publisher: ClassVar[str] = "SEC filings"

    def __init__(self, web: PublicWeb, tickers: Sequence[str]) -> None:
        self._web = web
        self._tickers = tickers

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        given = env.get(COMPANIES, "").upper().replace(".", "-").split(",")
        tickers = list(dict.fromkeys(name.strip() for name in given if name.strip()))
        if not tickers:
            raise SettingsError(f"No companies are chosen. Set {COMPANIES} in .env.")
        if len(tickers) > _MOST or not all(_TICKER.fullmatch(name) for name in tickers):
            raise SettingsError(
                f"{COMPANIES} in .env needs up to {_MOST} share symbols with commas between them."
            )
        return cls(PublicWeb(cls.name, cls.publisher, contact(env, "The SEC")), tickers)

    def feeds(self) -> Sequence[str]:
        numbers = read_numbers(self._web.get(_NAMES).body)
        if unknown := [name for name in self._tickers if name not in numbers]:
            self.warning = f"The SEC has no company called {', '.join(unknown)}."
        # Two kinds of share in one company share its filings.
        found = dict.fromkeys(numbers[name] for name in self._tickers if name in numbers)
        if not found:
            raise SourceError(self.warning or "No companies were found.")
        return tuple(found)

    def seconds_between(self, feed: str, now: datetime) -> float:
        there = now.astimezone(NEW_YORK)
        # It takes filings from 06:00 to 22:00 on weekdays.
        if there.weekday() > 4 or not 6 <= there.hour < 22:
            return 600
        return max(20, len(self._tickers))

    def fetch(self, feed: str) -> Original:
        return self._web.get(_LIST.format(feed))

    @staticmethod
    def read(original: Original) -> Sequence[NewsItem]:
        try:
            content = json.loads(original.body)
            recent = content["filings"]["recent"]
            rows = zip(
                recent["accessionNumber"],
                recent["form"],
                recent["acceptanceDateTime"],
                recent["filingDate"],
                recent["items"],
                recent["reportDate"],
                strict=True,
            )
            name, number = str(content["name"]), int(content["cik"])
            return [_item(name, number, *row) for row in rows if _plain(row[1])]
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            raise NewsError(f"The SEC's list can't be read ({type(error).__name__}).") from None


def read_numbers(body: bytes) -> dict[str, str]:
    """Each share symbol's company number, as the ten digits the SEC uses."""
    try:
        rows: list[dict[str, Any]] = list(json.loads(body).values())
        return {str(row["ticker"]).upper(): f"{int(row['cik_str']):010d}" for row in rows}
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise NewsError(f"The SEC's company list can't be read ({type(error).__name__}).") from None


def _plain(form: str) -> str | None:
    return _FORMS.get(form.removesuffix("/A"))


def _item(
    name: str, number: int, id_: str, form: str, accepted: str, filed: str, codes: str, period: str
) -> NewsItem:
    what = _plain(form) or form
    about = [_EVENTS[code] for code in codes.split(",") if code in _EVENTS]
    if about:
        what = about[0] if len(about) == 1 else f"{about[0]} and more"
    changed = ", corrected" if form.endswith("/A") else ""
    details = [f"Form {form}, {_plain(form)}{changed}."]
    if len(about) > 1:
        details.append(f"It covers {', '.join(about[:-1])} and {about[-1]}.")
    if period:
        details.append(f"For {period}.")
    folder = f"https://www.sec.gov/Archives/edgar/data/{number}/{id_.replace('-', '')}"
    return NewsItem(
        source=Edgar.name,
        id=id_,
        kind=Kind.FILINGS,
        title=f"{name}: {what}{changed}",
        summary=" ".join(details),
        link=f"{folder}/{id_}-index.htm",
        published_at=_released(accepted, filed),
    )


def _released(accepted: str, filed: str) -> datetime:
    """When it could first be seen. One that arrives late in the day waits for the next morning."""
    at = datetime.fromisoformat(accepted)
    day = datetime.combine(datetime.fromisoformat(filed).date(), time(6), NEW_YORK)
    return day if day.date() > at.astimezone(NEW_YORK).date() else at
