from datetime import timedelta

import pytest
from news_fakes import seen

from trade_engine.alerts import duration, wanted, words
from trade_engine.news import Kind, NewsError, NewsItem
from trade_engine.settings import SettingsError


def test_speeches_are_only_sent_when_asked_for() -> None:
    assert wanted({}) == {Kind.RATES, Kind.INFLATION, Kind.JOBS, Kind.FILINGS}
    assert wanted({"NEWS_ALERTS": " Speeches,rates "}) == {Kind.SPEECHES, Kind.RATES}


def test_a_wrong_choice_is_refused_without_repeating_it() -> None:
    with pytest.raises(SettingsError, match="NEWS_ALERTS") as caught:
        wanted({"NEWS_ALERTS": "rates,SYNTHETIC-secret"})
    assert "SYNTHETIC" not in str(caught.value)


@pytest.mark.parametrize(
    ("seconds", "text"),
    [
        (0.4, "at once"),
        (1, "1 second later"),
        (90, "90 seconds later"),
        (150, "2 minutes later"),
        (7200, "2 hours later"),
    ],
)
def test_the_delay_in_words(seconds: float, text: str) -> None:
    assert duration(timedelta(seconds=seconds)) == text


def test_the_message_has_the_source_the_times_and_the_link() -> None:
    text = words(seen("a"), "Made-up News")
    assert text.split("\n\n") == [
        "SYNTHETIC a",
        "Nothing real.",
        "Made-up News. Out 14:00 New York time on 4 Jan, seen 60 seconds later.",
        "https://example.com/a",
    ]


def news(**changes: str) -> NewsItem:
    base = seen("a").item
    fields = {"title": base.title, "summary": base.summary, "link": base.link, "id": "a"}
    return NewsItem(
        source="made-up", kind=Kind.JOBS, published_at=base.published_at, **(fields | changes)
    )


def test_text_from_a_feed_becomes_one_plain_line() -> None:
    title = news(title="A <b>big</b>\n\x07 change\u202e").title
    assert title == "A big change"
    twice = news(title="SYNTHETIC board&#39;s", summary="SYNTHETIC board&#39;s")
    assert (twice.title, twice.summary) == ("SYNTHETIC board's", "")
    assert len(news(summary="long " * 999).summary) <= 600


@pytest.mark.parametrize("link", ["javascript:alert(1)", "http://example.com", ""])
def test_an_unsafe_link_is_refused(link: str) -> None:
    with pytest.raises(NewsError):
        news(link=link)
