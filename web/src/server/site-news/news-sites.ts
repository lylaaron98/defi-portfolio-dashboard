/*
 * News sites' own free lists of headlines. Each one is off until the owner names it in `NEWS_SITES`,
 * because each has its own terms: see `docs/news.md`. The engine has the same list in
 * `adapters/headline_feeds`, and a test checks that the two match.
 */
import type { Publisher } from "./publishers";

const SITES: { id: string; name: string; address: string }[] = [
  {
    id: "marketwatch",
    name: "MarketWatch",
    address: "https://feeds.content.dowjones.io/public/rss/mw_topstories",
  },
  {
    id: "wsj",
    name: "Wall Street Journal",
    address: "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain",
  },
  { id: "bbc", name: "BBC News", address: "https://feeds.bbci.co.uk/news/business/rss.xml" },
];

/** The sites the owner named. A name that isn't known is left out. */
export function newsSites(): Publisher[] {
  const names = (process.env.NEWS_SITES ?? "").split(",").map((name) => name.trim().toLowerCase());
  return SITES.filter(({ id }) => names.includes(id) || names.includes("all")).map(
    ({ name, address }) => ({
      name,
      kind: "site",
      asksForContact: false,
      fresh: 30_000,
      feeds: [{ address }],
    }),
  );
}
