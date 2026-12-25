// SYNTHETIC: every gap, count and name here is made up
import PriceDataRoute from "@/app/dashboard/price-data/page";
import { samplePriceData } from "@/server/page-data/samples/price-data";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { everyMonth, storedSchema } from "../lib/stored";

vi.mock("next/navigation", async () => import("@/test/search-params"));
const host = vi.hoisted(() => ({ name: "localhost:3000" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: host.name }) }));

const covered = {
  id: "made-up/AAA",
  name: "AAA",
  kind: "Share prices",
  source: "Made-up prices",
  zone: "New York",
  contracts: 0,
  first: "2027-11-02",
  last: "2028-01-04",
  prices: 700,
  months: [
    { month: "2027-11", prices: 400 },
    { month: "2028-01", prices: 300 },
  ],
  days: [
    { day: "2028-01-03", state: "skipped", stored: 389, expected: 390, notes: [] },
    { day: "2028-01-04", state: "complete", stored: 390, expected: 390, notes: [] },
  ],
};
const other = { ...covered, id: "made-up/BBB", name: "BBB", days: [covered.days[1]] };
const gap = {
  instrument: "made-up/AAA",
  name: "AAA",
  day: "2028-01-03",
  from: "11:00",
  to: "11:01",
  minutes: 1,
  times: 1,
  what: "missing, unexplained",
  reason: "SYNTHETIC reason",
  skip: true,
};
const quiet = { ...gap, instrument: "made-up/BBB", name: "BBB", reason: "Quiet", skip: false };
const answer = { coverage: [covered, other], gaps: [gap, quiet], odd: [] };

const engine = vi.fn();
const show = async (content: object = answer, status = 200) => {
  engine.mockResolvedValue(Response.json(content, { status }));
  return renderWithProviders(<MantineProvider>{await PriceDataRoute()}</MantineProvider>);
};
const open = (name: string) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Price data pages" })).getByRole("link", {
      name,
    }),
  );

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard/price-data");
  host.name = "localhost:3000";
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", "");
  vi.stubGlobal("fetch", engine);
  engine.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("shows what's really stored on the owner's computer, and drops the sample mark", async () => {
  await show();
  expect(engine.mock.calls[0][0]).toMatch(/\/stored$/);
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.getByText("Days tests skip").nextElementSibling).toHaveTextContent("1");
  await open("Stored");
  expect(screen.getByRole("table", { name: "Stored prices" })).toHaveTextContent("Made-up prices");
});

it("opens one instrument's gaps from its row", async () => {
  await show();
  await userEvent.click(screen.getByRole("button", { name: "AAA: 1 to skip. Show its gaps" }));
  const table = screen.getByRole("table", { name: "Gaps" });
  expect(table).toHaveTextContent("SYNTHETIC reason");
  expect(table).not.toHaveTextContent("BBB");
  expect(window.location.search).toBe("?tab=gaps");
});

it("shows only the gaps that make a test skip its day, when asked", async () => {
  await show();
  await open("Gaps");
  expect(screen.getByRole("table", { name: "Gaps" })).toHaveTextContent("BBB");
  await userEvent.click(screen.getByRole("radio", { name: "Tests skip" }));
  expect(screen.getByRole("table", { name: "Gaps" })).not.toHaveTextContent("BBB");
  await open("Odd prices");
  expect(screen.getByText("No odd prices found.")).toBeInTheDocument();
});

it("shows a month with nothing stored as empty, even across a new year", async () => {
  expect(everyMonth(covered.months).map(({ month }) => month)).toEqual([
    "2027-11",
    "2027-12",
    "2028-01",
  ]);
  await show();
  await open("Stored");
  expect(screen.getByText("Dec 2027").closest("li")).toHaveTextContent("None");
});

it.each([
  ["what the engine says", { problem: "SYNTHETIC problem" }, 503, "SYNTHETIC problem"],
  ["an answer it can't read", { coverage: "no" }, 200, /isn’t answering/],
  ["an empty database", { coverage: [], gaps: [], odd: [] }, 200, /No prices are stored yet/],
])("shows %s as a problem, never samples", async (_, content, status, text) => {
  await show(content, status);
  expect(screen.getByRole("alert")).toHaveTextContent(text);
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.queryByText("QQQ")).not.toBeInTheDocument();
});

it.each([
  ["REAL_PRICES", "", "localhost:3000"],
  ["VERCEL", "1", "localhost:3000"],
  ["REAL_PRICES", "on", "data.example.com"],
])("shows samples anywhere else (%s=%s at %s)", async (name, value, at) => {
  vi.stubEnv(name, value);
  host.name = at;
  await show();
  expect(engine).not.toHaveBeenCalled();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
});

it("has samples in the form the engine sends, whose gaps match their days", () => {
  const { coverage, gaps, odd } = storedSchema.parse(samplePriceData());
  for (const { skip, instrument, day } of [...gaps, ...odd]) {
    const days = coverage.find(({ id }) => id === instrument)!.days;
    const { state } = days.find((each) => each.day === day)!;
    if (skip) expect(state).toBe("skipped");
  }
  const states = coverage.flatMap(({ days }) => days).filter(({ state }) => state !== "complete");
  expect(states).toHaveLength(gaps.length + odd.filter(({ skip }) => skip).length);
});
