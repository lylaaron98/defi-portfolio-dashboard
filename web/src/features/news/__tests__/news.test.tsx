// SYNTHETIC: every release, company and time here is made up
import NewsRoute from "@/app/dashboard/news/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, screen, within } from "@testing-library/react";
import { howLong } from "../lib/real-news";

const refresh = vi.fn();
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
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
  speeds: [{ source: "made-up", items: 3, medianSeconds: 12, slowestSeconds: 240 }],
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

const engine = vi.fn();
const show = async (content: object = answer, status = 200) => {
  engine.mockResolvedValue(Response.json(content, { status }));
  return renderWithProviders(<MantineProvider>{await NewsRoute()}</MantineProvider>);
};

beforeEach(() => {
  host.name = "localhost:3000";
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", "");
  vi.stubGlobal("fetch", engine);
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
  expect(screen.getByRole("link", { name: "SYNTHETIC decision" })).toHaveAttribute(
    "href",
    "https://example.com/a",
  );
  expect(screen.getByText("Out 14:00,")).toBeInTheDocument();
  expect(screen.getByText("(12 seconds later)")).toBeInTheDocument();
});

it("shows what's due in New York time, without columns the timetable can't fill", async () => {
  await show();
  const table = screen.getByRole("table", { name: "Coming releases" });
  expect(table).toHaveTextContent("Fri 7 Jul, 08:30");
  expect(within(table).queryByText("Effect")).not.toBeInTheDocument();
});

it("shows how fast each publisher is, and what's wrong with one", async () => {
  await show();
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
  ["VERCEL", "1", "localhost:3000"],
  ["REAL_PRICES", "on", "news.example.com"],
])("shows samples anywhere else (%s=%s at %s)", async (name, value, at) => {
  vi.stubEnv(name, value);
  host.name = at;
  await show();
  expect(engine).not.toHaveBeenCalled();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
});

it("looks again while it's open", async () => {
  vi.useFakeTimers();
  const { unmount } = await show();
  act(() => void vi.advanceTimersByTime(30_000));
  expect(refresh).toHaveBeenCalledTimes(2);
  unmount();
  vi.advanceTimersByTime(60_000);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it.each([
  [0.3, "at once"],
  [1, "1 second"],
  [150, "3 minutes"],
  [7200, "2 hours"],
])("writes %s seconds as %s", (seconds, text) => {
  expect(howLong(seconds)).toBe(text);
});
