// SYNTHETIC: every headline, outlet, company and price here is made up
import { renderWithProviders } from "@/test/test-utils";
import { chooseSide } from "@/features/dashboard/lib/menu-side";
import { keep } from "@/features/prices/lib/own-list";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { ShareTag, SharePrices } from "../components/share-tags";
import { NewsPage } from "../components/news-page";
import { areasOf, namesOneOf, symbolOf } from "../lib/areas";
import { frontPage, headlineOf, isImportant, pictureOf } from "../lib/front-page";
import type { CalendarEvent, News, Release } from "../lib/types";
import { useFrontPage } from "../lib/use-front-page";
import { inView, mayBeIn, viewsFor } from "../lib/views";

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const NOW = Date.UTC(2028, 0, 4, 19);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const item = (title: string, more: Partial<Release> = {}): Release => ({
  id: title,
  kind: "site",
  title,
  summary: "",
  publisher: "Made-up Site",
  at: NOW - HOUR,
  day: "2028-01-04",
  published: "13:00",
  link: "https://example.com/a",
  ...more,
});
const post = (title: string, more: Partial<Release> = {}) =>
  item(title, { kind: "social", desk: "business", by: `@${title}`, ...more });
const all = { side: "stocks", now: NOW, since: -Infinity, saidSince: -Infinity } as const;
const DEAL = "SYNTHETIC Madeup Corp agrees to buy Sample Ltd";

describe("what the front page picks", () => {
  it("leads with the story most outlets have, and counts each outlet once", () => {
    const page = frontPage(
      [
        item("SYNTHETIC rates", { why: ["Interest rates", "Inflation"] }),
        item(DEAL, { publisher: "A" }),
        item(DEAL, { publisher: "B", id: "b" }),
        item(DEAL, { publisher: "C", id: "c" }),
      ],
      all,
    );
    expect(page.lead?.lead.title).toBe(DEAL);
    expect(page.reported).toHaveLength(1);
    expect(page.reported[0].others).toHaveLength(2);
  });

  it("puts something that happened above advice, when only one outlet has each", () => {
    const page = frontPage(
      [
        item("SYNTHETIC: how you can save", { why: ["Inflation"], at: NOW }),
        item("SYNTHETIC prices cool", { why: ["Inflation"] }),
      ],
      all,
    );
    expect(page.lead?.lead.title).toBe("SYNTHETIC prices cool");
    expect(page.reported).toEqual([]);
    expect(page.mentioned).toEqual([{ name: "Inflation", count: 2 }]);
  });

  it("shows each story once, whatever it's about", () => {
    const whys = ["Inflation", "Nvidia", "Results", "Jobs", "Apple", "Deals", "Growth", "Dell"];
    const { lead, tiles, sections } = frontPage(
      whys.map((why) => item(`SYNTHETIC ${why}`, { why: [why] })),
      all,
    );
    const shown = [lead, ...tiles, ...sections.flatMap(({ stories }) => stories)];
    const titles = shown.map((story) => story?.lead.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).toHaveLength(whys.length);
  });

  it("leaves out what's a day old, or from before everyone's posts reach back to", () => {
    const releases = [
      item("SYNTHETIC now"),
      item("SYNTHETIC early", { at: NOW - 9 * HOUR }),
      item("SYNTHETIC old", { at: NOW - 30 * HOUR }),
    ];
    const titles = (since: number) => {
      const { lead, tiles, sections } = frontPage(releases, { ...all, since });
      return [lead, ...tiles, ...sections.flatMap(({ stories }) => stories)]
        .map((story) => story?.lead.title)
        .sort();
    };
    expect(titles(-Infinity)).toEqual(["SYNTHETIC early", "SYNTHETIC now"]);
    expect(titles(NOW - 8 * HOUR)).toEqual(["SYNTHETIC now"]);
    // With nothing recent, the latest there is has to do
    expect(frontPage([releases[2]], all).lead?.lead.title).toBe("SYNTHETIC old");
  });

  it("gives each leader one place, and never one from a chat", () => {
    const by = (publisher: string, title: string, more: Partial<Release> = {}) =>
      post(title, { publisher, desk: "officials", at: NOW - 40 * HOUR, ...more });
    const { leaders } = frontPage(
      [
        by("Made-up Bank", "SYNTHETIC one", { why: ["Interest rates"] }),
        by("Made-up Bank", "SYNTHETIC two"),
        by("Followed", "SYNTHETIC three", { desk: undefined, followed: true }),
        by("Chat", "SYNTHETIC four", { desk: undefined, followed: true, app: "telegram" }),
        by("Outlet", "SYNTHETIC five", { desk: "business" }),
        by("Made-up Office", "SYNTHETIC six", { at: NOW - 11 * 24 * HOUR }),
      ],
      all,
    );
    expect(leaders.map(({ title }) => title)).toEqual(["SYNTHETIC one", "SYNTHETIC three"]);
  });

  it("has sections for the side of the site it's on", () => {
    const releases = ["Bitcoin", "Ether", "Solana", "XRP", "Zcash", "Hacks and outages"].map(
      (why) => item(`SYNTHETIC ${why}`, { why: [why] }),
    );
    const areas = frontPage(releases, { ...all, side: "crypto" }).sections.map(({ area }) => area);
    expect(areas).toContain("crypto");
    expect(areas).not.toContain("companies");
  });

  it("borrows a picture from another outlet with the story, and says whose it is", () => {
    const lead = item(DEAL);
    const other = post(DEAL, { publisher: "Other", picture: "https://example.com/p.jpg" });
    expect(pictureOf({ lead, others: [other] })).toEqual({
      address: "https://example.com/p.jpg",
      from: "Other",
    });
    expect(pictureOf({ lead, others: [] })).toBeNull();
  });

  it("writes a headline from what a post links to, or its first sentence", () => {
    const link = "https://example.com/a";
    expect(
      headlineOf(post("Words", { story: { link, title: "SYNTHETIC title | Made-up Site" } })),
    ).toBe("SYNTHETIC title");
    expect(headlineOf(post("Words", { story: { link, title: "SYNTHETIC - one more" } }))).toBe(
      "SYNTHETIC - one more",
    );
    const long = `SYNTHETIC U.S. prices rose 2.5% in a month nobody expected. ${"More words. ".repeat(12)}`;
    expect(headlineOf(post(long))).toBe(
      "SYNTHETIC U.S. prices rose 2.5% in a month nobody expected.",
    );
  });

  it("marks decisions and figures as important, and a feature as not", () => {
    const alone = (release: Release) => ({ lead: release, others: [] });
    expect(isImportant(alone(item("SYNTHETIC", { why: ["Interest rates", "Inflation"] })))).toBe(
      true,
    );
    expect(isImportant(alone(item("SYNTHETIC", { why: ["Markets"] })))).toBe(false);
  });
});

describe("what a story is about", () => {
  it.each([
    [{ why: ["Nvidia", "Results"] }, ["tech", "companies"]],
    [{ why: ["Bitcoin"] }, ["crypto"]],
    [{ why: ["Coinbase"] }, ["crypto", "companies"]],
    [{ why: ["Interest rates"], desk: "world" as const }, ["economy", "world"]],
    [{ topic: "Filings" as const }, ["companies"]],
    [{ topic: "Fed" as const }, ["economy"]],
    [{ why: [] }, ["companies"]],
    [{ kind: "official" as const }, ["economy"]],
    [{ title: "SYNTHETIC AI office" }, ["tech"]],
  ])("%j", (more, areas) => {
    expect(areasOf(item("SYNTHETIC", more))).toEqual(areas);
  });

  it("knows what a name trades under, and a coin from a fund with the same letters", () => {
    expect(["Nvidia", "$ABC", "$BTC", "Bitcoin", "OpenAI", "Inflation"].map(symbolOf)).toEqual([
      "NVDA",
      "ABC",
      "BTC-USD",
      "BTC-USD",
      undefined,
      undefined,
    ]);
  });

  it("finds the shares someone follows by symbol or name, and not by a common word", () => {
    const names = (title: string, why: string[] = []) =>
      namesOneOf(
        [
          { symbol: "MADE", name: "Madeup Holdings Inc." },
          { symbol: "TGT", name: "Target Corp" },
        ],
        item(title, { why }),
      );
    expect(names("SYNTHETIC Madeup opens an office")).toBe(true);
    expect(names("SYNTHETIC $MADE moves")).toBe(true);
    expect(names("SYNTHETIC Madeupper opens an office")).toBe(false);
    expect(names("SYNTHETIC madeup words")).toBe(false);
    expect(names("Target of a SYNTHETIC inquiry")).toBe(false);
    expect(names("SYNTHETIC", ["Target"])).toBe(true);
    expect(namesOneOf([], item("SYNTHETIC"))).toBe(false);
  });

  it("asks everyone for older posts when a view depends on what each says", () => {
    expect(mayBeIn("tech", { desk: "world" })).toBe(true);
    expect(mayBeIn("world", { desk: "business" })).toBe(false);
    expect(mayBeIn("official", { desk: "officials" })).toBe(false);
    expect(inView("tech", item("SYNTHETIC", { why: ["Nvidia"] }))).toBe(true);
  });

  it("offers no view that only holds posts beside samples", () => {
    const values = viewsFor("stocks", false).map(({ value }) => value);
    expect(values).toEqual(["all", "flash", "economy", "tech", "companies", "official"]);
    expect(viewsFor("crypto", true).map(({ value }) => value)).not.toContain("watchlist");
  });
});

describe("how long it stays the same", () => {
  const first = item("SYNTHETIC first", { why: ["Jobs"] });
  const bigger = item("SYNTHETIC bigger", { why: ["Jobs", "Inflation"], at: NOW });
  const base = {
    releases: [first],
    now: NOW,
    side: "stocks" as const,
    past: null,
    choice: "",
    hold: false,
  };
  const start = () =>
    renderHook((asked: typeof base) => useFrontPage(asked), { initialProps: base });

  it("waits a few minutes before it's picked again", () => {
    const { result, rerender } = start();
    rerender({ ...base, releases: [bigger, first], now: NOW + MINUTE });
    expect(result.current.lead?.lead).toBe(first);
    rerender({ ...base, releases: [bigger, first], now: NOW + 6 * MINUTE });
    expect(result.current.lead?.lead).toBe(bigger);
  });

  it("stays while it's held, and changes at once with who's read", () => {
    const { result, rerender } = start();
    const later = { ...base, releases: [bigger, first], now: NOW + 60 * MINUTE, hold: true };
    rerender(later);
    expect(result.current.lead?.lead).toBe(first);
    rerender({ ...later, choice: "other outlets" });
    expect(result.current.lead?.lead).toBe(bigger);
  });

  it("drops something that's deleted straight away", () => {
    const { result, rerender } = start();
    rerender({ ...base, releases: [bigger], now: NOW + MINUTE });
    expect(result.current.lead).toBeNull();
  });
});

describe("on the page", () => {
  const event = (id: string, more: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id,
    title: `SYNTHETIC ${id}`,
    topic: "Economy",
    day: "2028-01-28",
    time: "08:30",
    ...more,
  });
  const news: News = {
    today: "2028-01-27",
    now: NOW,
    checks: [],
    calendar: [event("report"), event("later", { day: "2028-02-10" })],
    releases: [
      item("SYNTHETIC Nvidia profits jump"),
      item("SYNTHETIC Nvidia opens an office", { id: "n2", publisher: "B" }),
      item("SYNTHETIC jobs report beats forecasts", { id: "j" }),
    ],
  };
  const site = vi.fn<(address: string) => Promise<Response>>();
  const show = (source: string | null = "SYNTHETIC", since: number | null = null) =>
    renderWithProviders(
      <MantineProvider>
        <NewsPage connection={{ source: "made-up", since }} news={news} source={source} />
      </MantineProvider>,
    );
  const feed = () =>
    within(screen.getByRole("searchbox", { name: "Search the feed" }).closest("section")!);

  beforeEach(() => {
    window.history.replaceState(null, "", "/dashboard/news");
    localStorage.clear();
    chooseSide("stocks");
    vi.stubGlobal("fetch", site);
    site.mockReset().mockRejectedValue(new Error("away"));
    vi.stubGlobal(
      "WebSocket",
      class {
        close() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("goes from a section to everything on it, and back", () => {
    show();
    expect(screen.getByRole("region", { name: "Top stories" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Tech and AI" }));
    expect(screen.queryByRole("region", { name: "Top stories" })).not.toBeInTheDocument();
    expect(feed().getAllByRole("article")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: "Top stories" }));
    expect(feed().getAllByRole("article")).toHaveLength(3);
  });

  it("searches for a name that came up most", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /^Nvidia/ }));
    expect(screen.getByRole("searchbox", { name: "Search the feed" })).toHaveValue("Nvidia");
    expect(feed().getAllByRole("article")).toHaveLength(2);
  });

  it("shows only the shares someone follows, from a list that stays in the browser", () => {
    keep({ symbol: "NVDA", name: "Nvidia" }, true);
    show();
    site.mockClear();
    fireEvent.click(screen.getByRole("radio", { name: "My watchlist" }));
    expect(feed().getAllByRole("article")).toHaveLength(2);
    expect(site).not.toHaveBeenCalled();
    keep({ symbol: "NVDA", name: "Nvidia" }, false);
  });

  it("keeps only what matters at the side when asked", () => {
    show();
    const line = () => screen.getByRole("list", { name: "24/7" });
    expect(within(line()).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Important only" }));
    expect(line()).not.toHaveTextContent("opens an office");
  });

  it("adds at most two companies a day to what's coming up, and next month's too", async () => {
    site.mockImplementation(async (address) => {
      const month = new URL(address, "https://example.com").searchParams.get("month");
      const events = ["AAA", "BBB", "CCC"].map((symbol) =>
        event(`${symbol} ${month}`, { topic: "Earnings", time: null, day: `${month}-28` }),
      );
      return address.includes("earnings")
        ? Response.json({ source: "made-up", events })
        : Response.json({ problem: "SYNTHETIC" }, { status: 503 });
    });
    show("SYNTHETIC", 1);
    const list = screen.getByRole("list", { name: "Coming releases" });
    await waitFor(() => expect(list).toHaveTextContent("BBB 2028-02"));
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((each) => each.textContent),
    ).toEqual([
      expect.stringContaining("SYNTHETIC report"),
      expect.stringContaining("AAA 2028-01"),
      expect.stringContaining("BBB 2028-01"),
      expect.stringContaining("SYNTHETIC later"),
      expect.stringContaining("AAA 2028-02"),
      expect.stringContaining("BBB 2028-02"),
    ]);
  });

  it("asks for no prices or company results until a source is connected", () => {
    show();
    expect(site.mock.calls.filter(([address]) => address.includes("prices"))).toEqual([]);
  });

  it("says a post isn't confirmed wherever it shows", () => {
    renderWithProviders(
      <MantineProvider>
        <NewsPage
          news={{ ...news, releases: [post("SYNTHETIC", { desk: "officials" })] }}
          source="SYNTHETIC"
        />
      </MantineProvider>,
    );
    // The lead, the leader, the line at the side, and everything in order
    expect(screen.getAllByText(/Not confirmed/)).toHaveLength(4);
  });
});

it("shows a price's move beside its name, and only the name without one", () => {
  const quote = { symbol: "NVDA", last: 110, lastAt: 1, bid: null, ask: null, before: 100 };
  const { rerender } = render(
    <SharePrices value={{ NVDA: { quote, trail: [] } }}>
      <ShareTag name="Nvidia" short />
    </SharePrices>,
  );
  expect(screen.getByTitle("Nvidia")).toHaveTextContent("NVDA▲ +10.00%");
  rerender(<ShareTag name="Nvidia" short />);
  expect(screen.getByTitle("Nvidia")).toHaveTextContent(/^NVDA$/);
});
