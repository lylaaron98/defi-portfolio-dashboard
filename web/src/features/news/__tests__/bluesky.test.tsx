// SYNTHETIC: every account, post and time here is made up
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NewsPage } from "../components/news-page";
import { follow, following, nameIn } from "../lib/following";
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
  render(
    <MantineProvider>
      <NewsPage news={news} source={source} />
    </MantineProvider>,
  );
const account = { did: DID, handle: "synthetic.example", name: "SYNTHETIC Writer" };

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard/news");
  localStorage.clear();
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
  expect(await screen.findByText("SYNTHETIC old post")).toBeInTheDocument();
  expect(screen.queryByText("SYNTHETIC other")).not.toBeInTheDocument();

  stream.say({ rkey: "new", record: { text: "SYNTHETIC new post", createdAt: at(-1) } });
  stream.say({ rkey: "r", record: { text: "SYNTHETIC reply", createdAt: at(-1), reply: {} } });
  stream.say({ rkey: "s", did: "did:plc:b", record: { text: "SYNTHETIC else", createdAt: at(0) } });
  const items = within(screen.getByRole("list")).getAllByRole("listitem");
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
  expect(screen.getByText("SYNTHETIC early").closest("li")).toHaveTextContent("Just now");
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
