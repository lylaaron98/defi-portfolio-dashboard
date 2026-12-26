// SYNTHETIC: every group, person and message here is made up
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { fireEvent, screen, within } from "@testing-library/react";
import { NewsPage } from "../components/news-page";
import { newsSchema, realNews } from "../lib/real-news";
import { isFrom, telegramOff } from "../lib/views";

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const NAME = "SYNTHETIC market chat";
const message = {
  id: "-7/3",
  group: NAME,
  writer: "SYNTHETIC Person",
  text: "SYNTHETIC first line\nand a second",
  link: "https://t.me/c/8/3",
  page: "https://www.example.com/story",
  pageTitle: "SYNTHETIC story",
  sentAt: "2028-01-04T19:00:00+00:00",
  seenAt: "2028-01-04T19:00:02+00:00" as string | null,
};
const headline = {
  id: "site/h",
  publisher: NAME,
  official: false,
  title: "SYNTHETIC stocks headline",
  link: "https://example.com/h",
  publishedAt: "2028-01-04T18:00:00+00:00",
  seenAt: "2028-01-04T18:00:30+00:00",
  steady: true,
};
const on = { state: "on", problem: null as string | null, names: [NAME], lost: [] as string[] };
const news = (groups: object = {}, messages: object[] = [message]) =>
  realNews(
    newsSchema.parse({
      items: [],
      headlines: [headline],
      speeds: [],
      groups: { ...on, messages, ...groups },
      running: true,
      sources: [],
      alerts: "off",
      events: [],
    }),
    new Date("2028-01-04T19:05:00Z"),
  );
const show = (...of: Parameters<typeof news>) =>
  renderWithProviders(
    <MantineProvider>
      <NewsPage news={news(...of)} source="SYNTHETIC" />
    </MantineProvider>,
  );
const choose = async (name: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: "One site or platform" }));
  fireEvent.click(await screen.findByRole("option", { name }));
};
/** Everything in order, without the front page above it and the column beside it, which have the same news. */
const feed = () =>
  within(screen.getByRole("searchbox", { name: "Search the feed" }).closest("section")!);
const titles = () =>
  feed()
    .queryAllByRole("heading", { level: 3 })
    .map((each) => each.textContent);

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard/news");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("away")));
  vi.stubGlobal(
    "EventSource",
    class extends EventTarget {
      close() {}
    },
  );
  vi.stubGlobal(
    "WebSocket",
    class {
      close() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it("shows a message with who wrote it, where, and that nobody has checked it", () => {
  show();
  const [item] = within(feed().getAllByRole("list")[0]).getAllByRole("listitem");
  expect(item).toHaveTextContent(NAME);
  expect(item).toHaveTextContent("SYNTHETIC Person");
  expect(item).toHaveTextContent("Not confirmed");
  expect(item).toHaveTextContent("(2 seconds later)");
  expect(within(item).getByRole("link", { name: /first line/ })).toHaveAttribute(
    "href",
    message.link,
  );
  expect(within(item).getByRole("link", { name: /SYNTHETIC story/ })).toHaveAttribute(
    "href",
    message.page,
  );
});

it("doesn't say when one was seen that was there before the app started", () => {
  show({}, [{ ...message, seenAt: null }]);
  const [item] = within(feed().getAllByRole("list")[0]).getAllByRole("listitem");
  expect(item).toHaveTextContent("Out 14:00");
  expect(item).not.toHaveTextContent("seen");
});

it("leaves out a link that isn't safe, and keeps the message and the rest", () => {
  show({}, [{ ...message, link: "javascript:alert(1)", page: "http://example.com" }]);
  const [item] = within(feed().getAllByRole("list")[0]).getAllByRole("listitem");
  expect(item).toHaveTextContent("SYNTHETIC first line");
  expect(within(item).queryByRole("link")).not.toBeInTheDocument();
  expect(titles()).toHaveLength(2);
});

it("folds a very long message until someone asks for it", () => {
  show({}, [{ ...message, text: `${"SYNTHETIC ".repeat(100)}end` }]);
  expect(titles()[0]).toMatch(/…$/);
  fireEvent.click(screen.getByRole("button", { name: "Show all of it" }));
  expect(titles()[0]).toMatch(/end$/);
  expect(screen.queryByRole("button", { name: "Show all of it" })).not.toBeInTheDocument();
});

it("picks out Telegram, or one group, apart from a news site with the same name", async () => {
  show();
  expect(titles()).toHaveLength(2);
  await choose("Telegram");
  expect(titles()).toEqual([message.text]);
  const [title] = titles();
  const { releases } = news();
  expect(
    releases.filter((each) => isFrom(`group:${NAME}`, each)).map((each) => each.title),
  ).toEqual([title]);
  expect(releases.filter((each) => isFrom(`site:${NAME}`, each)).map((each) => each.title)).toEqual(
    ["SYNTHETIC stocks headline"],
  );
  expect(releases.filter((each) => isFrom("bluesky", each))).toEqual([]);
});

it("says what to do while it isn't signed in", async () => {
  show({ state: "off", problem: "SYNTHETIC: sign in first", names: [] }, []);
  await choose("Telegram (not connected)");
  expect(titles()).toEqual([]);
  expect(screen.getByText("SYNTHETIC: sign in first")).toBeInTheDocument();
});

it("keeps what's there when the connection is lost, and says so", async () => {
  show({ state: "starting", problem: "SYNTHETIC: can't be reached" });
  await choose("Telegram");
  expect(titles()).toEqual([message.text]);
  expect(screen.getByText("SYNTHETIC: can't be reached")).toBeInTheDocument();
});

it("lists the groups on Sources, with one that can't be read any more", () => {
  show({ names: [NAME, "SYNTHETIC gone"], lost: ["SYNTHETIC gone"] });
  fireEvent.click(screen.getByRole("link", { name: "Sources" }));
  const [list] = screen.getAllByRole("list", { name: "Your Telegram groups" });
  const [first, second] = within(list).getAllByRole("listitem");
  expect(first).not.toHaveTextContent("doesn’t let you");
  expect(second).toHaveTextContent("doesn’t let you read this one");
  expect(screen.getByText(/^Connected/)).toBeInTheDocument();
});

it.each([
  [undefined, /on your own computer/],
  [{ ...on, state: "starting" as const }, /Connecting/],
  [{ ...on, state: "problem" as const, problem: "SYNTHETIC" }, /SYNTHETIC/],
])("explains why nothing shows", (groups, words) => {
  expect(telegramOff(groups)).toMatch(words);
});
