"""News sites' own free lists of headlines, and official ones that are only worth a headline.

A news site is off until the owner names it in `NEWS_SITES`, because each has its own terms. What
they say is in `docs/news.md`. Sites whose terms rule out programs aren't here.

The live site has the same list in `web/src/server/site-news/news-sites.ts`, and a test there checks
that the two match.
"""

from collections.abc import Sequence

from trade_engine.adapters.public_web import PublicWeb, read_feed
from trade_engine.headlines import Headline, HeadlineSource
from trade_engine.news import NewsError
from trade_engine.originals import Original


class NewsSite(HeadlineSource):
    def __init__(
        self, name: str, publisher: str, address: str, official: bool = False, seconds: float = 30
    ) -> None:
        self.name = name
        self.publisher = publisher
        self.official = official
        self.seconds_between = seconds
        self.address = address
        self._web = PublicWeb(name, publisher)

    def fetch(self) -> Original:
        return self._web.get(self.address)

    def read(self, original: Original) -> Sequence[Headline]:
        found = []
        for entry in read_feed(original.body, skip_bad=True):
            try:
                found.append(
                    Headline(
                        source=self.name,
                        id=entry.id,
                        title=entry.title,
                        link=entry.link,
                        published_at=entry.published_at,
                    )
                )
            except NewsError:
                continue
        # One odd story shouldn't hide the rest, but a list with nothing usable is a problem.
        if not found:
            raise NewsError(f"{self.publisher} sent a list with no headlines that can be read.")
        return found


NEWS_SITES: tuple[HeadlineSource, ...] = (
    NewsSite(
        "ecb", "European Central Bank", "https://www.ecb.europa.eu/rss/press.html", official=True
    ),
    # Its own pages say to keep an answer for 5 minutes.
    NewsSite(
        "white-house-orders",
        "White House orders",
        "https://www.whitehouse.gov/presidential-actions/feed/",
        official=True,
        seconds=300,
    ),
    NewsSite(
        "white-house-statements",
        "White House statements",
        "https://www.whitehouse.gov/briefings-statements/feed/",
        official=True,
        seconds=300,
    ),
    NewsSite(
        "marketwatch",
        "MarketWatch",
        "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    ),
    NewsSite(
        "wsj",
        "Wall Street Journal",
        "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain",
    ),
    NewsSite("bbc", "BBC News", "https://feeds.bbci.co.uk/news/business/rss.xml"),
)
