// SYNTHETIC: every release, company and time here is made up
import { GET } from "@/app/api/news/route";
import NewsRoute from "@/app/dashboard/news/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { inView, onSide, placed } from "../lib/views";
import { monthsFrom, weeksOf } from "../lib/calendar";
import { inNewYork, momentOf } from "../lib/new-york";
import { NewsPage } from "../components/news-page";
import { howLong, howLongAgo, newsSchema, realNews } from "../lib/real-news";
import type { News } from "../lib/types";

const refresh = vi.fn();
const router = { refresh };
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => router,
}));
const host = vi.hoisted(() => ({ name: "localhost:3000" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: host.name }) }));

const item = {
  id: "made-up/a",
  source: "made-up",
  topic: "Fed",
  title: "SYNTHETIC decision",
  summary: "",
  link: "https://example.com/a",
  publishedAt: "2028-01-04T19:00:00+00:00",
  seenAt: "2028-01-04T19:00:12+00:00",
  steady: true,
};
const answer = {
  items: [item],
  headlines: [] as object[],
  speeds: [{ source: "made-up", items: 3, medianSeconds: 12, slowestSeconds: 240 }],
  groups: { state: "off", problem: "SYNTHETIC: not set up", names: [], lost: [], messages: [] },
  running: true,
  sources: [
    {
      name: "made-up",
      publisher: "Made-up News",
      checkedAt: "2028-01-04T19:05:09.123456+00:00",
      problem: null,
    },
    { name: "other", publisher: "Other News", checkedAt: null, problem: "It’s away." },
  ],
  alerts: "on",
  events: [
    { id: "e", title: "SYNTHETIC report", topic: "Economy", at: "2028-07-07T12:30:00+00:00" },
  ],
};

const headline = {
  id: "site/h",
  publisher: "Made-up Site",
  official: false,
  title: "SYNTHETIC stocks headline",
  link: "https://example.com/h",
  publishedAt: "2028-01-04T19:02:00+00:00",
  seenAt: "2028-01-04T19:02:30+00:00",
  steady: true,
};

/** What the page listens to, so that a test can say something new came. */
class FakeStream extends EventTarget {
  static opened: FakeStream[] = [];
  closed = false;
  constructor(readonly address: string) {
    super();
    FakeStream.opened.push(this);
  }
  close() {
    this.closed = true;
  }
}

const engine = vi.fn();
const show = async (content: object = answer, status = 200) => {
  engine.mockResolvedValue(Response.json(content, { status }));
  return renderWithProviders(<MantineProvider>{await NewsRoute()}</MantineProvider>);
};

/** Everything in order, without the front page above it and the column beside it, which have the same news. */
const feed = () =>
  within(screen.getByRole("searchbox", { name: "Search the feed" }).closest("section")!);
const tab = (name: string) => fireEvent.click(screen.getByRole("link", { name }));

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard/news");
  host.name = "localhost:3000";
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", "");
  vi.stubGlobal("fetch", engine);
  vi.stubGlobal("EventSource", FakeStream);
  // Bluesky never answers here
  vi.stubGlobal(
    "WebSocket",
    class {
      close() {}
    },
  );
  FakeStream.opened = [];
  engine.mockReset();
  refresh.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("shows real news with its link and how late it was, and drops the sample mark", async () => {
  await show();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(feed().getByRole("link", { name: "SYNTHETIC decision" })).toHaveAttribute(
    "href",
    "https://example.com/a",
  );
  expect(screen.getByText("Out 14:00,")).toBeInTheDocument();
  expect(screen.getByText("(12 seconds later)")).toBeInTheDocument();
});

it("shows what's due in New York time", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2028, 5, 20, 15));
  await show();
  const list = screen.getByRole("list", { name: "Coming releases" });
  expect(list).toHaveTextContent("Fri 7 Jul, 08:30");
});

it("shows how fast each publisher is, and what's wrong with one", async () => {
  await show();
  tab("Sources");
  const table = screen.getByRole("table", { name: /How fast/ });
  expect(table).toHaveTextContent("Checked 14:05:09, New York time");
  expect(table).toHaveTextContent("12 seconds");
  expect(table).toHaveTextContent("4 minutes");
  expect(table).toHaveTextContent("It’s away.");
  expect(screen.getByRole("status")).toHaveTextContent("running. Phone alerts are on.");
});

it("doesn't give a delay for news that was out before the collector started", async () => {
  const seenAt = "2028-01-06T15:00:00+00:00";
  await show({ ...answer, running: false, items: [{ ...item, seenAt, steady: false }] });
  expect(screen.getByText("seen 6 Jan, 10:00")).toBeInTheDocument();
  expect(screen.queryByText(/later\)/)).not.toBeInTheDocument();
  tab("Sources");
  expect(screen.getByRole("status")).toHaveTextContent("isn’t running");
});

it.each([
  ["what the engine says", { problem: "SYNTHETIC problem" }, 503, "SYNTHETIC problem"],
  ["an answer it can't read", { items: "no" }, 200, /isn’t answering/],
  ["an unsafe link", { ...answer, items: [{ ...item, link: "javascript:x" }] }, 200, /isn’t/],
])("shows %s as a problem, never samples", async (_, content, status, text) => {
  await show(content, status);
  expect(screen.getByRole("alert")).toHaveTextContent(text);
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.queryByText(/Example:/)).not.toBeInTheDocument();
});

it.each([
  ["REAL_PRICES", "", "localhost:3000"],
  ["REAL_PRICES", "on", "news.example.com"],
])("shows samples anywhere else (%s=%s at %s)", async (name, value, at) => {
  vi.stubEnv(name, value);
  host.name = at;
  await show();
  expect(engine).not.toHaveBeenCalled();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
});

it("searches the whole feed, and says how many it found", async () => {
  const other = { ...item, id: "made-up/b", title: "SYNTHETIC speech", summary: "On housing" };
  await show({ ...answer, items: [item, other] });
  const search = screen.getByRole("searchbox", { name: "Search the feed" });
  fireEvent.change(search, { target: { value: "HOUSING synthetic" } });
  expect(screen.getByRole("status")).toHaveTextContent("1 of 2 items");
  expect(feed().getByText("SYNTHETIC speech")).toBeInTheDocument();
  expect(feed().queryByText("SYNTHETIC decision")).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: "nothing like it" } });
  expect(screen.getByText("None of them mention that.")).toBeInTheDocument();
});

it("shows what's due by month, and on one day", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2028, 5, 20, 15));
  const event = answer.events[0];
  const second = { ...event, id: "f", title: "SYNTHETIC rates", at: "2028-07-26T18:00:00+00:00" };
  await show({ ...answer, events: [event, second] });
  tab("Calendar");
  // It opens on the month of the next release
  expect(screen.getByRole("table", { name: "July 2028" })).toBeInTheDocument();
  const before = screen.getByRole("button", { name: "Month before" });
  fireEvent.click(before);
  expect(screen.getByRole("table", { name: "June 2028" })).toBeInTheDocument();
  expect(screen.getByText("Nothing due on this topic this month.")).toBeInTheDocument();
  expect(before).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Month after" }));
  expect(screen.getByRole("button", { name: "Month after" })).toBeDisabled();
  const list = () => screen.getByRole("table", { name: "Due this month" });
  expect(within(list()).getAllByRole("row")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "26 Jul 2028, SYNTHETIC rates" }));
  expect(within(list()).getAllByRole("row")).toHaveLength(2);
  expect(list()).toHaveTextContent("Wed 26 Jul, 14:00, in 36 days");
  // On this device it can be another time, and even another day
  const there = new Date(second.at);
  fireEvent.click(screen.getByRole("radio", { name: "My time" }));
  const time = [there.getHours(), there.getMinutes()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  expect(list()).toHaveTextContent(`${there.getDate()} Jul, ${time}`);
});

it("knows New York's summer and winter time", () => {
  for (const at of ["2028-01-04T19:00:00.000Z", "2028-07-07T12:30:00.000Z"]) {
    const { day, time } = inNewYork(at);
    expect(new Date(momentOf(day, time)).toISOString()).toBe(at);
  }
});

it("lays a month out in weeks from Monday", () => {
  const weeks = weeksOf("2028-02");
  expect(weeks).toHaveLength(5);
  expect(weeks[0]).toEqual([null, "2028-02-01", ...weeks[0].slice(2)]);
  expect(weeks[4]).toEqual(["2028-02-28", "2028-02-29", null, null, null, null, null]);
  expect(monthsFrom("2027-12-31", "2028-02-01")).toEqual(["2027-12", "2028-01", "2028-02"]);
});

describe("while it's open", () => {
  const latest = realNews(newsSchema.parse({ ...answer, headlines: [headline] }), new Date());
  const site = vi.fn<(address: string) => Promise<Response>>();
  const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
  const open = async () => {
    vi.useFakeTimers();
    const page = await show();
    vi.stubGlobal("fetch", site);
    return page;
  };
  beforeEach(() => {
    site
      .mockReset()
      .mockImplementation(async () => Response.json({ source: "SYNTHETIC", data: latest }));
  });

  it("asks for the news alone every 15 seconds, whichever tab it's on", async () => {
    const { unmount } = await open();
    tab("Calendar");
    await pass(30);
    expect(site.mock.calls.map(([address]) => address)).toEqual(["/api/news", "/api/news"]);
    // Refreshing the page would have the menu fetch every other page again
    expect(refresh).not.toHaveBeenCalled();
    tab("Feed");
    expect(feed().getByText("SYNTHETIC stocks headline")).toBeInTheDocument();
    unmount();
    await pass(60);
    expect(site).toHaveBeenCalledTimes(2);
  });

  it("asks for nothing while nobody can see it, and at once when they can", async () => {
    await open();
    const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await pass(60);
    expect(site).not.toHaveBeenCalled();
    seen.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    expect(site).toHaveBeenCalledTimes(1);
    seen.mockRestore();
  });

  it("keeps its news when the site stops answering, and says it isn't updating", async () => {
    await open();
    site.mockRejectedValue(new Error("away"));
    await pass(15);
    expect(screen.queryByText("Not updating")).not.toBeInTheDocument();
    await pass(15);
    expect(screen.getByText("Not updating")).toBeInTheDocument();
    expect(feed().getByText("SYNTHETIC decision")).toBeInTheDocument();
    site.mockResolvedValue(Response.json({ source: "SYNTHETIC", data: latest }));
    await pass(15);
    expect(screen.queryByText("Not updating")).not.toBeInTheDocument();
    expect(feed().getByText("SYNTHETIC stocks headline")).toBeInTheDocument();
  });

  it("has the page itself deal with someone who's signed out", async () => {
    await open();
    site.mockResolvedValue(Response.json({ problem: "Sign in first." }, { status: 401 }));
    await pass(15);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("asks at once when the engine has something new, and again if that came during an answer", async () => {
    const { unmount } = await open();
    const [stream] = FakeStream.opened;
    expect(stream.address).toBe("/api/news/live");
    act(() => {
      stream.dispatchEvent(new Event("changed"));
      stream.dispatchEvent(new Event("changed"));
      stream.dispatchEvent(new Event("changed"));
    });
    expect(site).toHaveBeenCalledTimes(1);
    await pass(0);
    expect(site).toHaveBeenCalledTimes(2);
    unmount();
    expect(stream.closed).toBe(true);
  });
});

it("never asks again for samples", async () => {
  vi.stubEnv("REAL_PRICES", "");
  vi.useFakeTimers();
  await show();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(engine).not.toHaveBeenCalled();
  expect(FakeStream.opened).toHaveLength(0);
});

it("gives an open page the same news as the page itself", async () => {
  engine.mockResolvedValue(Response.json(answer));
  const reply = await GET();
  expect(reply.headers.get("cache-control")).toBe("no-store");
  expect(await reply.json()).toMatchObject({
    data: { releases: [{ title: "SYNTHETIC decision" }] },
  });
});

it("puts news sites in the same feed, marked apart from official news", async () => {
  await show({ ...answer, headlines: [headline] });
  const [first, second] = feed()
    .getAllByRole("article")
    .map((article) => article.closest<HTMLElement>("li"));
  expect(first).toHaveTextContent("Made-up Site");
  expect(first).toHaveTextContent("(30 seconds later)");
  expect(first).not.toHaveTextContent("Straight from the source");
  expect(second).toHaveTextContent("Straight from the source");
  fireEvent.click(screen.getByRole("radio", { name: "Official" }));
  expect(feed().queryByText("SYNTHETIC stocks headline")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Companies" }));
  expect(feed().getByText("SYNTHETIC stocks headline")).toBeInTheDocument();
  expect(feed().queryByText("SYNTHETIC decision")).not.toBeInTheDocument();
});

it("says how to turn news sites on while none is", async () => {
  await show();
  tab("Sources");
  expect(screen.getByText(/NEWS_SITES/)).toBeInTheDocument();
});

describe("while new items keep coming", () => {
  const before = realNews(newsSchema.parse(answer), new Date());
  const after = realNews(newsSchema.parse({ ...answer, headlines: [headline] }), new Date());
  const client = new QueryClient();
  const page = (news: News) => (
    <QueryClientProvider client={client}>
      <MantineProvider>
        <NewsPage news={news} source="SYNTHETIC" />
      </MantineProvider>
    </QueryClientProvider>
  );
  const scrolledTo = (top: number) => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top } as DOMRect);
    fireEvent.scroll(window);
  };
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows one straight away", () => {
    const { rerender } = render(page(before));
    rerender(page(after));
    expect(feed().getByText("SYNTHETIC stocks headline")).toBeInTheDocument();
  });

  it("holds them while it's paused, and says how many", () => {
    const { rerender } = render(page(before));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    rerender(page(after));
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.queryByText("SYNTHETIC stocks headline")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show 1 new item" }));
    expect(feed().getByText("SYNTHETIC stocks headline")).toBeInTheDocument();
    expect(screen.getByText("Paused")).toBeInTheDocument();
  });

  it("doesn't move the page under someone reading further down", () => {
    const { rerender } = render(page(before));
    scrolledTo(-500);
    rerender(page(after));
    expect(feed().queryByText("SYNTHETIC stocks headline")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Top stories" })).not.toHaveTextContent("headline");
    // The line at the side is short and always the same length, so it carries on
    expect(screen.getByRole("list", { name: "24/7" })).toHaveTextContent("headline");
    expect(screen.getByRole("button", { name: "Show 1 new item" })).toBeInTheDocument();
    scrolledTo(200);
    expect(feed().getByText("SYNTHETIC stocks headline")).toBeInTheDocument();
  });
});

it.each([
  [30_000, "Just now"],
  [4 * 60_000, "4 min ago"],
  [3 * 3_600_000, "3 h ago"],
  [30 * 3_600_000, "Tue 4 Jan"],
])("writes an age of %s as %s", (gone, text) => {
  expect(howLongAgo(gone, "2028-01-04")).toBe(text);
});

it.each([
  [0.3, "at once"],
  [1, "1 second"],
  [150, "3 minutes"],
  [7200, "2 hours"],
])("writes %s seconds as %s", (seconds, text) => {
  expect(howLong(seconds)).toBe(text);
});

it.each([
  ["SYNTHETIC: Adjusting imports of widgets into the United States", false],
  ["SYNTHETIC: Presidential message on a holiday", true],
])("shows a government office's release only when it's about money: %s", (title, general) => {
  const read = placed({
    id: "1",
    kind: "official",
    title,
    summary: "",
    publisher: "White House orders",
    day: "2028-01-04",
    published: "",
  });
  expect(read).toMatchObject({ general, sides: ["crypto", "stocks"] });
  expect(inView("officials", read)).toBe(true);
  expect(inView("official", read)).toBe(true);
});

describe("where a release or a site's headline belongs", () => {
  const one = { id: "1", summary: "", publisher: "Made-up Site", day: "2028-01-04", published: "" };
  it.each([
    ["site", undefined, "SYNTHETIC cake recipe for the holidays", ["stocks"], true],
    ["site", undefined, "SYNTHETIC bitcoin slips", ["crypto"], false],
    ["official", "Fed", "SYNTHETIC statement", ["crypto", "stocks"], undefined],
    ["official", "Filings", "SYNTHETIC 8-K", ["stocks"], undefined],
    ["official", "Filings", "SYNTHETIC bitcoin purchase", ["crypto", "stocks"], undefined],
    ["social", undefined, "SYNTHETIC bitcoin slips", ["crypto"], undefined],
  ] as const)("%s, %s: %s", (kind, topic, title, sides, general) => {
    const read = placed({ ...one, kind, topic, title });
    expect(read.sides).toEqual(sides);
    expect(read.general).toBe(general);
    expect(onSide("crypto", read)).toBe((sides as readonly string[]).includes("crypto"));
    expect(onSide(null, read)).toBe(true);
  });
});
