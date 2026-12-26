"""Reading each publisher's real layout. The words and figures are SYNTHETIC."""

import json
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from trade_engine.adapters import HEADLINE_SOURCES, NEWS_SOURCES
from trade_engine.adapters.edgar import Edgar, read_numbers
from trade_engine.adapters.federal_reserve import FederalReserve
from trade_engine.adapters.headline_feeds import NewsSite
from trade_engine.adapters.labor_statistics import LaborStatistics, read_timetable
from trade_engine.adapters.public_web import PublicWeb, read_feed
from trade_engine.news import Kind, NewsError
from trade_engine.originals import Original
from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

AT = datetime(2028, 3, 15, 19, 0, tzinfo=UTC)
CONTACT = "SYNTHETIC@example.com"

RSS = """\ufeff<?xml version="1.0" encoding="utf-8" ?>
<rss version="2.0"><channel><title>SYNTHETIC</title><item>
<title><![CDATA[SYNTHETIC statement ]]></title>
<link><![CDATA[https://www.example.com/a.htm]]></link>
<guid isPermaLink="true">https://www.example.com/a.htm</guid>
<description><![CDATA[SYNTHETIC statement ]]></description>
<category>Monetary Policy</category>
<pubDate>Wed, 15 Mar 2028 18:00:00 GMT</pubDate>
</item></channel></rss>"""

ATOM = """<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>SYNTHETIC</title><entry>
<title>SYNTHETIC index rises 9.9%</title>
<link href="https://www.example.com/cpi.htm"/>
<id>cpi-2028_03_14__07_50_31</id>
<content type="html">&lt;p&gt;SYNTHETIC prices &lt;b&gt;rose&lt;/b&gt;.&lt;/p&gt;</content>
<published>2028-03-14T{time}-04:00</published><updated>2028-03-14T{time}-04:00</updated>
<category term="News Release"/>
</entry></feed>"""

TIMETABLE = """BEGIN:VCALENDAR\r
VERSION:2.0\r
BEGIN:VTIMEZONE\r
TZID:US-Eastern\r
BEGIN:STANDARD\r
DTSTART:20001029T020000\r
END:STANDARD\r
END:VTIMEZONE\r
BEGIN:VEVENT\r
DTSTART;TZID=US-Eastern:20280107T083000\r
DURATION:PT0M\r
SUMMARY:Employment\r
  Situation\r
UID:1\r
END:VEVENT\r
BEGIN:VEVENT\r
DTSTART;TZID=US-Eastern:20280108T100000\r
SUMMARY:Something else\r
END:VEVENT\r
END:VCALENDAR\r
"""


def page(address: str, body: str) -> Original:
    return Original(source="made-up", request=address, received_at=AT, body=body.encode())


def filings(**changes: list[str]) -> Original:
    recent = {
        "accessionNumber": ["0000000001-28-000001"],
        "form": ["8-K"],
        "acceptanceDateTime": ["2028-03-14T20:05:09.000Z"],
        "filingDate": ["2028-03-14"],
        "items": ["2.02,9.01"],
        "reportDate": ["2028-03-14"],
    }
    content = {"cik": "0000000099", "name": "SYNTHETIC Co", "filings": {"recent": recent | changes}}
    return page("https://data.sec.gov/submissions/CIK0000000099.json", json.dumps(content))


def test_a_rate_decision_keeps_its_official_time() -> None:
    address = "https://www.federalreserve.gov/feeds/press_monetary.xml"
    [item] = FederalReserve.read(page(address, RSS))
    assert item.published_at == datetime(2028, 3, 15, 18, 0, tzinfo=UTC)
    assert (item.kind, item.title, item.summary) == (Kind.RATES, "SYNTHETIC statement", "")


@pytest.mark.parametrize(("stamped", "out"), [("07:50:31.965", "12:30"), ("08:31:00", "12:31")])
def test_a_release_stamped_early_counts_from_its_official_time(stamped: str, out: str) -> None:
    body = ATOM.replace("{time}", stamped)
    [item] = LaborStatistics.read(page("https://www.bls.gov/feed/cpi.rss", body))
    assert f"{item.published_at:%H:%M}" == out
    assert (item.kind, item.summary) == (Kind.INFLATION, "SYNTHETIC prices rose .")


def test_the_timetable_gives_only_followed_releases_in_new_york_time() -> None:
    [event] = read_timetable(TIMETABLE.encode())
    assert (event.title, event.kind) == ("Employment Situation", Kind.JOBS)
    assert event.at.astimezone(UTC) == datetime(2028, 1, 7, 13, 30, tzinfo=UTC)
    with pytest.raises(NewsError):
        read_timetable(b"<html>")


def test_a_filing_says_what_its_about_and_links_to_it() -> None:
    [item] = Edgar.read(filings())
    assert item.title == "SYNTHETIC Co: results"
    assert item.summary == "Form 8-K, event report. For 2028-03-14."
    assert item.link == (
        "https://www.sec.gov/Archives/edgar/data/99/000000000128000001/0000000001-28-000001-index.htm"
    )
    assert item.published_at == datetime(2028, 3, 14, 20, 5, 9, tzinfo=UTC)


def test_a_late_filing_counts_from_the_next_morning() -> None:
    [item] = Edgar.read(
        filings(acceptanceDateTime=["2028-03-14T22:15:00.000Z"], filingDate=["2028-03-15"])
    )
    assert item.published_at == datetime(2028, 3, 15, 10, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("form", "title"),
    [("10-Q", "quarterly report"), ("10-K/A", "annual report, corrected"), ("4", None)],
)
def test_only_forms_that_are_news_are_kept(form: str, title: str | None) -> None:
    found = [item.title for item in Edgar.read(filings(form=[form], items=[""]))]
    assert found == ([f"SYNTHETIC Co: {title}"] if title else [])


@pytest.mark.parametrize("body", ["<html></html>", "[]", '{"filings": {}}', ""])
def test_a_page_that_isnt_filings_is_refused(body: str) -> None:
    with pytest.raises(NewsError):
        Edgar.read(page("https://data.sec.gov/", body))


def test_company_numbers_are_ten_digits() -> None:
    rows = {"0": {"cik_str": 99, "ticker": "synt", "title": "SYNTHETIC Co"}}
    assert read_numbers(json.dumps(rows).encode()) == {"SYNT": "0000000099"}


@pytest.mark.parametrize(
    "body",
    [
        "<html><body>Access denied</body></html>",
        "not a feed",
        '<!DOCTYPE x [<!ENTITY a "aaaa">]><rss><channel/></rss>',
        RSS.replace("Wed, 15 Mar 2028 18:00:00 GMT", "soon"),
    ],
)
def test_a_page_that_isnt_a_safe_feed_is_refused(body: str) -> None:
    with pytest.raises(NewsError):
        read_feed(body.encode())


def new_york(text: str) -> datetime:
    return datetime.fromisoformat(f"2028-03-{text}:00-04:00")


@pytest.mark.parametrize(
    ("source", "feed", "at", "seconds"),
    [
        (FederalReserve, "press_monetary", "15T14:00", 5),
        (FederalReserve, "press_monetary", "15T11:00", 30),
        (FederalReserve, "press_monetary", "18T14:00", 300),
        (LaborStatistics, "cpi", "14T08:30", 10),
        (LaborStatistics, "cpi", "14T08:27", 120),
        (LaborStatistics, "cpi", "14T10:00", 300),
        (LaborStatistics, "jolts", "14T10:00", 10),
        (Edgar, "0000000099", "14T16:05", 20),
        (Edgar, "0000000099", "14T23:00", 600),
    ],
)
def test_it_checks_faster_when_news_is_due(
    source: type[FederalReserve | LaborStatistics | Edgar], feed: str, at: str, seconds: float
) -> None:
    env = {"NEWS_CONTACT": CONTACT, "NEWS_COMPANIES": "SYNT"}
    assert source.from_settings(env).seconds_between(feed, new_york(at)) == seconds


def test_decisions_are_due_at_two_in_new_york_whatever_the_season() -> None:
    times = [event.at for event in FederalReserve.from_settings({}).events()]
    assert {f"{at:%H:%M}" for at in times} == {"14:00"}
    assert {at.weekday() for at in times} == {2}


def test_each_source_says_which_setting_it_needs() -> None:
    needs = {}
    for source in NEWS_SOURCES:
        try:
            source.from_settings({"NEWS_COMPANIES": "SYNT", "NEWS_CONTACT": "SYNTHETIC typo"})
        except SettingsError as error:
            assert "SYNTHETIC" not in str(error)
            needs[source.name] = "NEWS_CONTACT" in str(error)
    assert needs == {"labor-statistics": True, "sec-edgar": True}
    with pytest.raises(SettingsError, match="NEWS_COMPANIES"):
        Edgar.from_settings({"NEWS_CONTACT": CONTACT})
    with pytest.raises(SettingsError, match="NEWS_COMPANIES"):
        Edgar.from_settings({"NEWS_CONTACT": CONTACT, "NEWS_COMPANIES": "../x"})


@contextmanager
def website(code: int, body: bytes = b"", **headers: str) -> Iterator[tuple[str, list[str]]]:
    agents: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            agents.append(self.headers["User-Agent"])
            self.send_response(code)
            for name, value in headers.items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_: object) -> None:
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
        yield f"http://127.0.0.1:{server.server_port}/feed", agents
        server.shutdown()


def test_the_contact_address_only_goes_where_its_asked_for() -> None:
    with website(200, b"SYNTHETIC") as (address, agents):
        assert PublicWeb("a", "A", CONTACT).get(address).body == b"SYNTHETIC"
        original = PublicWeb("a", "A").get(address)
    assert agents == [f"personal-news-reader {CONTACT}", "personal-news-reader"]
    assert CONTACT not in original.request


@pytest.mark.parametrize("code", [302, 403, 429, 500])
def test_a_refusal_is_explained_and_never_followed_elsewhere(code: int) -> None:
    with website(code, Location="https://example.com") as (address, _):
        with pytest.raises(SourceError, match=f"error {code}"):
            PublicWeb("a", "A").get(address)


def test_an_unreachable_site_is_explained() -> None:
    with pytest.raises(SourceError, match="connection to A failed"):
        PublicWeb("a", "A").get("http://127.0.0.1:1/")


def test_one_odd_story_doesnt_hide_a_news_sites_others() -> None:
    good = RSS[RSS.index("<item>") : RSS.index("</item>") + 7]
    odd = [
        good.replace("Wed, 15 Mar 2028 18:00:00 GMT", "soon"),
        good.replace("https://www.example.com/a.htm]]></link>", "http://example.com]]></link>"),
        good.replace("SYNTHETIC statement ", ""),
    ]
    site = NewsSite("a", "A", "https://example.com/feed")
    [found] = site.read(page(site.address, RSS.replace(good, "".join([*odd, good]))))
    assert (found.source, found.title) == ("a", "SYNTHETIC statement")
    with pytest.raises(NewsError, match="no headlines"):
        site.read(page(site.address, RSS.replace(good, "".join(odd))))


def test_every_list_of_headlines_has_its_own_name() -> None:
    names = [source.name for source in NEWS_SOURCES]
    names += [source.name for source in HEADLINE_SOURCES]
    assert len(names) == len(set(names))
