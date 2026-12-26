// SYNTHETIC: every account, post and time here is made up
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { chooseSide } from "@/features/dashboard/lib/menu-side";
import { NewsPage } from "../components/news-page";
import { follow, following, nameIn } from "../lib/following";
import { generalNews, OUTLETS, outletsOff } from "../lib/outlets";
import { postFrom } from "../lib/posts";
import type { News } from "../lib/types";

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const DID = "did:plc:synthetic";
const NOW = Date.UTC(2028, 0, 4, 19);
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

class FakeSocket {
  static opened: FakeSocket[] = [];
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: string }) => void;
  closed = false;
  constructor(readonly address: string) {
    FakeSocket.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  say(change: object) {
    const payload = {
      did: DID,
      collection: "app.bsky.feed.post",
      operation: "create",
      time: at(0),
      ...change,
    };
    act(() => this.onmessage?.({ data: JSON.stringify({ type: "message", payload }) }));
  }
}

const profile = { did: DID, handle: "synthetic.example", displayName: "SYNTHETIC Writer" };
const post = (key: string, text: string, author = DID) => ({
  post: {
    uri: `at://${author}/app.bsky.feed.post/${key}`,
    author: { did: author },
    record: { text, createdAt: at(-3600) },
    indexedAt: at(-3600),
  },
});
const online = vi.fn<(address: string) => Promise<Response>>();
const news: News = {
  today: "2028-01-04",
  now: NOW,
  calendar: [],
  checks: [],
  releases: [
    {
      id: "a",
      kind: "official",
      title: "SYNTHETIC decision",
      summary: "",
      publisher: "Made-up Bank",
      at: NOW - 600_000,
      day: "2028-01-04",
      published: "13:50",
    },
  ],
};
const show = (source: string | null = "SYNTHETIC") =>
  renderWithProviders(
    <MantineProvider>
      <NewsPage news={news} source={source} />
    </MantineProvider>,
  );
/** Everything in order, without the front page above it and the column beside it, which have the same news. */
const feed = () =>
  within(screen.getByRole("searchbox", { name: "Search the feed" }).closest("section")!);
const account = { did: DID, handle: "synthetic.example", name: "SYNTHETIC Writer" };

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard/news");
  localStorage.clear();
  outletsOff.save(OUTLETS.map(({ did }) => did));
  FakeSocket.opened = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", online);
  online.mockReset().mockImplementation(async (address) =>
    Response.json(
      address.includes("getProfile")
        ? profile
        : {
            feed: [post("old", "SYNTHETIC old post"), post("x", "SYNTHETIC other", "did:plc:b")],
          },
    ),
  );
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  vi.setSystemTime(NOW + 2000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ["https://bsky.app/profile/Synthetic.example/post/3abc?x=1", "synthetic.example"],
  ["bsky.app/profile/did:plc:abc123", "did:plc:abc123"],
  [" @synthetic.example ", "synthetic.example"],
  ["https://example.com/synthetic", null],
  ["synthetic", null],
  ["", null],
])("finds the name in %j", (text, name) => {
  expect(nameIn(text)).toBe(name);
});

it("follows someone from a pasted link, and stops again", async () => {
  show();
  expect(FakeSocket.opened).toHaveLength(0);
  expect(online).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Sources" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Bluesky link or name" }), {
    target: { value: "https://bsky.app/profile/synthetic.example" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Follow" }));
  const list = await screen.findByRole("list", { name: "Who you follow" });
  expect(list).toHaveTextContent("@synthetic.example");
  const [stream] = FakeSocket.opened;
  expect(new URL(stream.address).searchParams.getAll("dids")).toEqual([DID]);
  fireEvent.click(within(list).getByRole("button", { name: "Stop following SYNTHETIC Writer" }));
  expect(following.current()).toEqual([]);
  expect(stream.closed).toBe(true);
});

it.each([
  ["https://x.com/synthetic", null, /Only Bluesky/],
  ["not a name", null, /Paste a link/],
  ["synthetic.example", async () => Response.json({}, { status: 400 }), /no account/],
  ["synthetic.example", async () => Response.json({}, { status: 502 }), /isn’t answering/],
  ["synthetic.example", () => Promise.reject(new Error("away")), /isn’t answering/],
  [
    "synthetic.example",
    async () => Response.json({ ...profile, labels: [{ val: "!no-unauthenticated" }] }),
    /signed in to Bluesky/,
  ],
])("says why it can't follow %s", async (text, answer, problem) => {
  if (answer) online.mockImplementation(answer);
  await expect(follow(text)).rejects.toThrow(problem);
  expect(following.current()).toEqual([]);
});

it("shows recent posts, then each new one as it's written", async () => {
  following.save([account]);
  show();
  const [stream] = FakeSocket.opened;
  act(() => stream.onopen?.());
  expect(await feed().findByText("SYNTHETIC old post")).toBeInTheDocument();
  expect(screen.queryByText("SYNTHETIC other")).not.toBeInTheDocument();

  stream.say({ rkey: "new", record: { text: "SYNTHETIC new post", createdAt: at(-1) } });
  stream.say({ rkey: "r", record: { text: "SYNTHETIC reply", createdAt: at(-1), reply: {} } });
  stream.say({ rkey: "s", did: "did:plc:b", record: { text: "SYNTHETIC else", createdAt: at(0) } });
  const items = within(feed().getByRole("list", { name: "Everything, newest first" })).getAllByRole(
    "listitem",
  );
  expect(items).toHaveLength(3);
  expect(items[0]).toHaveTextContent("SYNTHETIC new post");
  expect(items[0]).toHaveTextContent("Not confirmed");
  expect(items[0]).toHaveTextContent("(3 seconds later)");
  expect(items[1]).toHaveTextContent("SYNTHETIC decision");
  expect(items[2]).not.toHaveTextContent("seen");
  expect(within(items[0]).getByRole("link")).toHaveAttribute(
    "href",
    `https://bsky.app/profile/${DID}/post/new`,
  );

  stream.say({ operation: "delete", rkey: "new" });
  expect(screen.queryByText("SYNTHETIC new post")).not.toBeInTheDocument();
});

it("never counts a post as later than Bluesky saw it", async () => {
  following.save([account]);
  show();
  FakeSocket.opened[0].say({ rkey: "n", record: { text: "SYNTHETIC early", createdAt: at(9e6) } });
  expect(feed().getByText("SYNTHETIC early").closest("li")).toHaveTextContent("Just now");
});

it("connects again after a drop, and picks up what it missed", async () => {
  following.save([account]);
  show();
  act(() => FakeSocket.opened[0].onclose?.());
  act(() => void vi.advanceTimersByTime(1_100));
  expect(FakeSocket.opened).toHaveLength(2);
  expect(new URL(FakeSocket.opened[1].address).host).not.toBe(
    new URL(FakeSocket.opened[0].address).host,
  );
  online.mockClear();
  act(() => FakeSocket.opened[1].onopen?.());
  await waitFor(() => expect(online).toHaveBeenCalledTimes(1));
});

it("never shows genuine posts beside samples", () => {
  following.save([account]);
  show(null);
  expect(FakeSocket.opened).toHaveLength(0);
  expect(screen.queryByRole("radio", { name: "Bluesky" })).not.toBeInTheDocument();
});

describe("with a news outlet on", () => {
  const [{ did, name }] = OUTLETS;
  const hours = (count: number) => -3600 * count;
  /** One page for each cursor, with a post for each hour. */
  const pages: Record<string, { hours: number[]; cursor?: string }> = {};
  let ends: ((seen: { isIntersecting: boolean }[]) => void)[] = [];
  /** Someone scrolls until the end of the list is near. */
  const nearEnd = async () => {
    await act(async () => ends.at(-1)?.([{ isIntersecting: true }]));
  };
  const asked = () => online.mock.calls.map(([address]) => new URL(address).searchParams);
  const titles = () =>
    feed()
      .getAllByRole("heading", { level: 3 })
      .map((each) => each.textContent);

  beforeEach(() => {
    outletsOff.save(OUTLETS.slice(1).map((each) => each.did));
    generalNews.save(true);
    ends = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(readonly tell: (typeof ends)[number]) {}
        observe() {
          ends.push(this.tell);
        }
        disconnect() {
          ends = ends.filter((each) => each !== this.tell);
        }
      },
    );
    pages[`${did} `] = { hours: [1, 2], cursor: "b" };
    pages[`${did} b`] = { hours: [3, 4], cursor: "c" };
    pages[`${did} c`] = { hours: [5] };
    pages[`${DID} `] = { hours: [2.5, 20], cursor: "z" };
    online.mockImplementation(async (address) => {
      const { searchParams: query } = new URL(address);
      const writer = query.get("actor") ?? "";
      const { cursor, hours: posted } = pages[`${writer} ${query.get("cursor") ?? ""}`];
      const feed = posted.map((hour) => {
        const item = post(`${hour}`, `SYNTHETIC ${writer === did ? "outlet" : "writer"} ${hour}`);
        const when = at(hours(hour));
        return {
          post: {
            ...item.post,
            author: { did: writer },
            record: { ...item.post.record, createdAt: when },
            indexedAt: when,
          },
        };
      });
      return Response.json({ cursor, feed });
    });
  });
  const start = async () => {
    show();
    await act(async () => FakeSocket.opened[0].onopen?.());
  };

  it("fills the feed without following anyone, and says it isn't confirmed", async () => {
    await start();
    const [, first] = within(
      feed().getByRole("list", { name: "Everything, newest first" }),
    ).getAllByRole("listitem");
    expect(first).toHaveTextContent(name);
    expect(first).toHaveTextContent("SYNTHETIC outlet 1");
    expect(first).toHaveTextContent("Not confirmed");
  });

  it("shows an outlet's financial posts only, until someone asks for the rest", async () => {
    generalNews.save(false);
    following.save([account]);
    online.mockImplementation(async (address) => {
      const writer = new URL(address).searchParams.get("actor") ?? "";
      const feed =
        writer === did
          ? [
              post("a", "SYNTHETIC shares fall after profits miss", did),
              post("b", "SYNTHETIC soup recipe for a cold evening", did),
            ]
          : [post("c", "SYNTHETIC garden photo")];
      return Response.json({ feed });
    });
    await start();
    const only = screen.getByRole("switch", { name: "Only financial news" });
    expect(only).toBeChecked();
    expect(titles()).toContain("SYNTHETIC shares fall after profits miss");
    expect(titles()).not.toContain("SYNTHETIC soup recipe for a cold evening");
    expect(titles()).toContain("SYNTHETIC garden photo");
    const looked = online.mock.calls.length;
    fireEvent.click(only);
    expect(titles()).toContain("SYNTHETIC soup recipe for a cold evening");
    expect(generalNews.current()).toBe(true);
    expect(online.mock.calls).toHaveLength(looked);
  });

  it("follows the site's crypto and stocks switch", async () => {
    generalNews.save(false);
    online.mockImplementation(async () =>
      Response.json({
        feed: [
          post("a", "SYNTHETIC Apple shares fall after profits miss", did),
          post("b", "SYNTHETIC bitcoin slips as miners sell", did),
          post("c", "SYNTHETIC the Fed raises interest rates", did),
        ],
      }),
    );
    await start();
    const [apple, bitcoin, rates] = [/Apple/, /bitcoin/, /interest rates/];
    const shown = () => titles().join("\n");
    expect(shown()).toMatch(apple);
    expect(shown()).toMatch(rates);
    expect(shown()).not.toMatch(bitcoin);
    expect(
      within(feed().getAllByRole("list", { name: "What it’s about" })[0]).getByText("Apple"),
    ).toBeInTheDocument();
    act(() => chooseSide("crypto"));
    expect(screen.getByRole("radio", { name: "Coins" })).toBeInTheDocument();
    expect(shown()).toMatch(bitcoin);
    expect(shown()).toMatch(rates);
    // Official figures are on both
    expect(shown()).toMatch(/SYNTHETIC decision/);
    expect(shown()).not.toMatch(apple);
    act(() => chooseSide("stocks"));
  });

  it("loads older posts each time the end is near, until there are none", async () => {
    await start();
    expect(titles()).toEqual(["SYNTHETIC decision", "SYNTHETIC outlet 1", "SYNTHETIC outlet 2"]);
    await nearEnd();
    expect(titles().slice(3)).toEqual(["SYNTHETIC outlet 3", "SYNTHETIC outlet 4"]);
    await nearEnd();
    expect(titles().at(-1)).toBe("SYNTHETIC outlet 5");
    expect(screen.getByText("That’s everything.")).toBeInTheDocument();
    expect(asked().map((query) => query.get("cursor"))).toEqual([null, "b", "c"]);
  });

  it("never shows a post that others could still slip in above", async () => {
    following.save([account]);
    await start();
    // The writer's older post is loaded, but the outlet's posts from in between aren't yet
    expect(titles()).not.toContain("SYNTHETIC writer 2.5");
    await nearEnd();
    expect(titles().slice(-3)).toEqual([
      "SYNTHETIC writer 2.5",
      "SYNTHETIC outlet 3",
      "SYNTHETIC outlet 4",
    ]);
    // Only the one whose posts stopped first was asked again
    expect(asked().slice(2)).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: "Following" }));
    expect(titles()).toEqual(["SYNTHETIC writer 2.5", "SYNTHETIC writer 20"]);
    fireEvent.click(screen.getByRole("radio", { name: "World" }));
    expect(feed().queryByText("SYNTHETIC writer 2.5")).not.toBeInTheDocument();
  });

  it("shows one site, and only goes further back through that one", async () => {
    following.save([account]);
    await start();
    fireEvent.click(screen.getByRole("combobox", { name: "One site or platform" }));
    fireEvent.click(await screen.findByRole("option", { name: "SYNTHETIC Writer" }));
    expect(titles()).toEqual(["SYNTHETIC writer 2.5", "SYNTHETIC writer 20"]);
    pages[`${DID} z`] = { hours: [30] };
    await nearEnd();
    expect(titles().at(-1)).toBe("SYNTHETIC writer 30");
    expect(asked().at(-1)?.get("actor")).toBe(DID);
    expect(asked()).toHaveLength(3);
    // A view is about everyone again
    fireEvent.click(screen.getByRole("radio", { name: "Companies" }));
    expect(titles()).toEqual(["SYNTHETIC outlet 1", "SYNTHETIC outlet 2"]);
  });

  it.each([
    ["X (not connected)", /X isn’t connected/],
    ["Telegram (on your computer)", /only show in the app on your own computer/],
  ])("says that %s has nothing to show, and asks for nothing", async (name, words) => {
    await start();
    fireEvent.click(screen.getByRole("combobox", { name: "One site or platform" }));
    fireEvent.click(await screen.findByRole("option", { name }));
    expect(feed().queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    expect(screen.getByText(words)).toBeInTheDocument();
    await nearEnd();
    expect(asked()).toHaveLength(1);
  });

  it("holds new posts for someone reading, while older ones still join the end", async () => {
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    FakeSocket.opened[0].say({
      did,
      rkey: "new",
      record: { text: "SYNTHETIC new", createdAt: at(-1) },
    });
    await nearEnd();
    expect(titles()).toContain("SYNTHETIC outlet 4");
    expect(titles()).not.toContain("SYNTHETIC new");
    fireEvent.click(screen.getByRole("button", { name: "Show 1 new item" }));
    expect(titles()[0]).toBe("SYNTHETIC new");
  });

  it("doesn't go back through everything for a search, unless it's asked to", async () => {
    await start();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "outlet 3" } });
    await nearEnd();
    expect(asked()).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Search further back" }));
    });
    expect(titles()).toEqual(["SYNTHETIC outlet 3"]);
  });

  it("says when older posts didn't come, and waits to be asked again", async () => {
    await start();
    online.mockRejectedValueOnce(new Error("away"));
    await nearEnd();
    expect(screen.getByRole("alert")).toHaveTextContent("Older posts couldn’t be loaded.");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(titles()).toContain("SYNTHETIC outlet 3");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says when an outlet doesn't answer, and names it on Sources", async () => {
    online.mockRejectedValue(new Error("away"));
    await start();
    fireEvent.click(screen.getByRole("button", { name: "1 account isn’t answering" }));
    fireEvent.click(screen.getByRole("link", { name: "Sources" }));
    expect(screen.getByText("@reuters.com. Not answering right now")).toBeInTheDocument();
  });

  it("goes back for everything written during a break", async () => {
    await start();
    act(() => FakeSocket.opened[0].onclose?.());
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_100)));
    pages[`${did} `] = { hours: [0.1], cursor: "gap" };
    pages[`${did} gap`] = { hours: [0.5, 1], cursor: "b" };
    await act(async () => FakeSocket.opened[1].onopen?.());
    expect(titles()).toContain("SYNTHETIC outlet 0.5");
  });

  it("switches one off, and stops asking when none is left", async () => {
    await start();
    fireEvent.click(screen.getByRole("link", { name: "Sources" }));
    fireEvent.click(screen.getByRole("switch", { name }));
    expect(FakeSocket.opened[0].closed).toBe(true);
    expect(FakeSocket.opened).toHaveLength(1);
    expect(screen.getByText("Every outlet is off.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Feed" }));
    expect(titles()).toEqual(["SYNTHETIC decision"]);
  });
});

describe("what a post says", () => {
  const read = (record: object, marked = false) =>
    postFrom(DID, "k", { createdAt: at(-60), ...record }, at(0), marked);
  const file = { ref: { $link: "bafsynthetic" } };
  const link = "https://www.example.com/a-story";
  const linked = { embed: { external: { uri: link, title: "SYNTHETIC story", thumb: file } } };

  it("keeps its story and picture, and drops the address it repeats", () => {
    expect(read({ text: "SYNTHETIC words\n\nRead more: exa.mple/4abc", ...linked })).toMatchObject({
      text: "SYNTHETIC words",
      story: { link, site: "example.com", title: "SYNTHETIC story" },
      picture: `https://cdn.bsky.app/img/feed_thumbnail/plain/${DID}/bafsynthetic`,
      video: false,
    });
    expect(read({ text: "SYNTHETIC story exa.mple/4abc", ...linked })?.story?.title).toBe(
      undefined,
    );
  });

  it("doesn't say where a shortened link leads", () => {
    const embed = { external: { uri: "https://bit.ly/synthetic", title: "SYNTHETIC story" } };
    expect(read({ text: "SYNTHETIC words", embed })?.story?.site).toBe(undefined);
  });

  it("finds a story in the words, and pictures beside a quote", () => {
    const facets = [{ features: [{ uri: link }] }];
    const embed = { media: { images: [{ image: file }] } };
    expect(read({ text: "SYNTHETIC words exa.mple/4abc", facets, embed })).toMatchObject({
      text: "SYNTHETIC words",
      story: { link },
      picture: expect.stringContaining("bafsynthetic"),
    });
  });

  it("shows a video by its first moment", () => {
    expect(read({ text: "SYNTHETIC", embed: { video: file } })).toMatchObject({
      video: true,
      picture: "https://video.bsky.app/watch/did%3Aplc%3Asynthetic/bafsynthetic/thumbnail.jpg",
    });
  });

  it.each(["javascript:alert(1)", "http://example.com/a", "nonsense"])(
    "never links to %s",
    (uri) => {
      expect(read({ text: "SYNTHETIC", embed: { external: { uri, title: "" } } })?.story).toBe(
        undefined,
      );
    },
  );

  it("leaves out a picture that comes with a warning", () => {
    expect(read({ text: "SYNTHETIC", ...linked }, true)?.picture).toBe(undefined);
    expect(read({ text: "SYNTHETIC", ...linked, labels: {} })?.picture).toBe(undefined);
  });
});
