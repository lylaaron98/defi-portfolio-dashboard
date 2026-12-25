// SYNTHETIC: every rule, price and result here is made up
import TradingRoute from "@/app/dashboard/trading/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = vi.fn();
const router = { push };
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => router,
}));
const host = vi.hoisted(() => ({ name: "localhost:3000" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: host.name }) }));

const run = (gap: string, profit: number | null, trades = 40) => ({
  gap,
  profit,
  trades,
  tooFew: trades < 30,
  winRate: 55,
  averageGain: 12.5,
  averageLoss: 7.25,
  largestFall: 80,
  worstDay: "2028-01-05",
  worstDayChange: -30.5,
  fees: 20,
  gapCost: 10,
});

const shares = {
  number: 7,
  madeAt: "2028-02-01T10:00:00.123456+00:00",
  rule: "made_up",
  version: "abc123",
  name: "QQQ",
  options: false,
  source: "made-up",
  simulator: "simple 1",
  part: "practice",
  from: "2028-01-03",
  to: "2028-01-05",
  final: { from: "2028-01-06", to: "2028-01-06" },
  runs: [run("assumed", 145.76)],
  trust: {
    verdict: "not enough",
    days: 250,
    tries: 14,
    byRule: 3,
    separate: 9.2,
    bars: [{ luck: 210.4, alone: 230.6, needed: 441 }] as (object | null)[],
  },
};
const options = {
  ...shares,
  number: 8,
  rule: "made_up_options",
  options: true,
  runs: [run("narrow", 121.27, 12), run("wide", -116.27, 11)],
  trust: { ...shares.trust, verdict: "too little", bars: [null, null] },
};

const trade = {
  name: "QQQ",
  quantity: 20,
  bought: { at: "2028-01-04T14:31:00+00:00", lastTrade: 101, price: 101.01 },
  end: { how: "sold", at: "2028-01-04T14:33:00+00:00", lastTrade: 112, price: 111.99 },
  gapCost: 0.4,
  fees: 4.35,
  gain: 215.25,
};
const detail = (gap: string, more = {}) => ({
  gap,
  days: [
    { day: "2028-01-04", total: 150.5 },
    { day: "2028-01-05", total: 145.76 },
  ],
  stopped: 1,
  uncertain: [] as string[],
  trades: [trade],
  allTrades: 1,
  ...more,
});
const more = {
  uses: { final: 2, byRule: 1, practice: 0 },
  problems: [] as string[],
  leftOut: [] as object[],
};

const list = {
  tests: [
    { ...options, group: 1 },
    { ...shares, group: 2 },
    { ...shares, number: 6, rule: "other", group: 2 },
  ],
};
const answers = new Map<string, [object, number?]>();
const engine = vi.fn(async (address: string) => {
  const [content, status] = answers.get(new URL(address).pathname + new URL(address).search)!;
  return Response.json(content, { status: status ?? 200 });
});
const show = async (asked: { result?: string } = {}) =>
  renderWithProviders(
    <MantineProvider>
      {await TradingRoute({ searchParams: Promise.resolve(asked) })}
    </MantineProvider>,
  );

const tab = (name: string) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Trading pages" })).getByRole("link", { name }),
  );

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard/trading");
  localStorage.clear();
  host.name = "localhost:3000";
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", "");
  vi.stubGlobal("fetch", engine);
  engine.mockClear();
  push.mockReset();
  answers.clear();
  answers.set("/results", [list]);
  answers.set("/result?number=7", [{ ...shares, ...more, details: [detail("assumed")] }]);
  answers.set("/result?number=8", [
    {
      ...options,
      ...more,
      details: [
        detail("narrow"),
        detail("wide", { trades: [{ ...trade, gain: -9 }], uncertain: ["SYNTHETIC reason"] }),
      ],
    },
  ]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("lists only results that compare in one table, and drops the sample mark", async () => {
  await show();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  const table = screen.getByRole("table", { name: "QQQ, practice, 3 Jan 2028 to 5 Jan 2028" });
  expect(within(table).getAllByRole("row")).toHaveLength(3);
  expect(within(table).queryByText("made_up_options")).not.toBeInTheDocument();
  await userEvent.click(within(table).getByRole("button", { name: "other" }));
  expect(push).toHaveBeenCalledWith("/dashboard/trading?result=6", { scroll: false });
  for (const [name, roles] of [
    ["Results", ["button", "table"]],
    ["Compare", ["button", "table", "combobox"]],
    ["Trades", ["button", "table", "combobox", "radio"]],
  ] as const) {
    await tab(name);
    for (const each of roles.flatMap((role) => screen.getAllByRole(role))) {
      expect(each).toHaveAccessibleName();
    }
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/);
  }
});

it("shows both gaps of an option result side by side, as estimates", async () => {
  await show({ result: "8" });
  const table = screen.getByRole("table", { name: "Both gaps side by side" });
  const [head, profit] = within(table).getAllByRole("row");
  expect(head).toHaveTextContent("EstimateNarrow gapWide gap");
  expect(profit).toHaveTextContent("+$121.27−$116.27");
  expect(screen.getAllByText(/Both are estimates/).length).toBeGreaterThan(0);
  expect(screen.getByText("Too few trades to judge")).toBeInTheDocument();
  expect(screen.getByText(/It finished 12 and 11\./)).toBeInTheDocument();
  expect(screen.getByText("Wide gap: SYNTHETIC reason")).toBeInTheDocument();
  await tab("Trades");
  await userEvent.click(screen.getByRole("radio", { name: "Wide gap" }));
  expect(screen.getByRole("table", { name: /^Trades by/ })).toHaveTextContent("−$9.00");
});

it("says how far to trust a result, and how many tries it took", async () => {
  await show({ result: "7" });
  const panel = screen.getByRole("region", { name: "How far to trust it" });
  expect(panel).toHaveTextContent("Not enough evidenceLuck could explain this result.");
  expect(panel).toHaveTextContent(
    "There were 14 tries on these dates, 3 by this rule and 11 by others.",
  );
  expect(panel).toHaveTextContent("together they count as about 9.");
  expect(within(panel).getByText("It needs").nextElementSibling).toHaveTextContent("$441");
  expect(within(panel).getByText("As the only try").nextElementSibling).toHaveTextContent("$231");
  const table = screen.getByRole("table", { name: "QQQ, practice, 3 Jan 2028 to 5 Jan 2028" });
  expect(within(table).getAllByText("Not enough evidence")).toHaveLength(2);
});

it("shows no bar with too little to go by, and doesn't mark down the only try", async () => {
  const { unmount } = await show({ result: "8" });
  let panel = screen.getByRole("region", { name: "How far to trust it" });
  expect(panel).toHaveTextContent("Too little to judge");
  expect(panel).toHaveTextContent("the worse of the two gaps");
  expect(within(panel).queryByText("It needs")).not.toBeInTheDocument();
  unmount();
  const trust = { ...shares.trust, tries: 1, byRule: 1, separate: 1, verdict: "held up" };
  answers.set("/result?number=7", [{ ...shares, trust, ...more, details: [detail("assumed")] }]);
  await show({ result: "7" });
  panel = screen.getByRole("region", { name: "How far to trust it" });
  expect(panel).toHaveTextContent("Held up so far");
  expect(panel).toHaveTextContent("the only version tried on these dates");
  expect(within(panel).queryByText("As the only try")).not.toBeInTheDocument();
});

it("shows both gaps of an option result against what each needs", async () => {
  const [bar] = shares.trust.bars;
  const trust = { ...shares.trust, bars: [bar, { luck: 220, alone: 240, needed: 460 }] };
  const details = [detail("narrow"), detail("wide")];
  answers.set("/result?number=8", [{ ...options, trust, ...more, details }]);
  await show({ result: "8" });
  const table = screen.getByRole("table", { name: "What it takes to stand out from luck" });
  expect(within(table).getByRole("row", { name: /It needs/ })).toHaveTextContent("$441$460");
});

it("shows each trade's stored prices in New York time, and counts the final checks", async () => {
  answers.set("/results", [{ tests: [{ ...shares, group: 1 }] }]);
  await show({ result: "7" });
  expect(screen.getByText("Those dates were used").nextElementSibling).toHaveTextContent("2 times");
  expect(screen.getByText("By this rule").nextElementSibling).toHaveTextContent("once");
  expect(screen.queryByText("Too few trades to judge")).not.toBeInTheDocument();
  expect(screen.queryByText(/estimate/i)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "See every trade" }));
  const trades = screen.getByRole("table", { name: "Trades by made_up" });
  expect(trades).toHaveTextContent("4 Jan 2028, 09:31 to 4 Jan 2028, 09:33");
  expect(trades).toHaveTextContent("$101.01last trade $101.00");
  expect(screen.queryByText(/estimate/i)).not.toBeInTheDocument();
});

it("filters trades, and opens another result's without leaving the tab", async () => {
  const held = { ...trade, name: "HELD", end: null, gain: null };
  const lost = { ...trade, name: "LOST", gain: -5 };
  const details = [detail("assumed", { trades: [trade, lost, held], allTrades: 900 })];
  answers.set("/result?number=7", [{ ...shares, ...more, details }]);
  window.history.replaceState(null, "", "/dashboard/trading?tab=trades&result=7");
  await show({ result: "7" });
  const rows = () => within(screen.getByRole("table", { name: "Trades by made_up" }));
  expect(rows().getAllByRole("row")).toHaveLength(4);
  expect(screen.getByText(/the latest 3 of 900/)).toHaveTextContent("Not enough evidence");
  await userEvent.click(screen.getByRole("radio", { name: "Lost" }));
  expect(screen.getByText("1 of 3 trades")).toBeInTheDocument();
  expect(rows().getAllByRole("row")).toHaveLength(2);
  expect(rows().getByText("LOST")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("combobox", { name: "Whose trades" }));
  await userEvent.click(
    await screen.findByRole("option", { name: "Result 6, other", hidden: true }),
  );
  expect(push).toHaveBeenCalledWith("/dashboard/trading?tab=trades&result=6", { scroll: false });
  // The open result stays open on the other tabs
  await tab("Results");
  expect(window.location.search).toBe("?result=7");
});

it("still offers the other results' trades when one can't be opened", async () => {
  answers.set("/result?number=8", [{ problem: "SYNTHETIC problem" }, 503]);
  window.history.replaceState(null, "", "/dashboard/trading?tab=trades");
  await show();
  expect(screen.getByText("SYNTHETIC problem")).toBeInTheDocument();
  expect(screen.getByText("Pick a result to see its trades.")).toBeInTheDocument();
});

it("only compares results that were tested in the same way", async () => {
  const wide = { ...options, number: 9, rule: "second_options", group: 1 };
  answers.set("/results", [{ tests: [...list.tests, wide] }]);
  window.history.replaceState(null, "", "/dashboard/trading?tab=compare");
  await show();
  const table = screen.getByRole("table", { name: "Both results side by side" });
  expect(within(table).getAllByRole("row")[0]).toHaveTextContent(
    "MeasureResult 8, made_up_optionsResult 9, second_options",
  );
  const row = (name: string) => within(table).getByRole("row", { name: new RegExp(`^${name}`) });
  expect(row("Profit after costs, narrow gap")).toHaveTextContent("+$121.27+$121.27");
  expect(row("Profit after costs, wide gap")).toHaveTextContent("−$116.27−$116.27");
  expect(row("How far to trust it")).toHaveTextContent("Too little to judge");
  expect(screen.getByText(/Both are estimates/)).toBeInTheDocument();
  const second = screen.getByRole("combobox", { name: "Second result" });
  await userEvent.click(second);
  const choices = screen.getByRole("listbox", { name: "Second result", hidden: true });
  const offered = within(choices).getAllByRole("option", { hidden: true });
  expect(offered.map((each) => each.textContent)).toEqual(["Result 9, second_options"]);
});

it("says when no two results compare", async () => {
  answers.set("/results", [{ tests: [{ ...shares, group: 1 }] }]);
  window.history.replaceState(null, "", "/dashboard/trading?tab=compare");
  await show();
  expect(screen.getByText(/nothing to compare yet/)).toBeInTheDocument();
});

it("says when a result no longer adds up, or its profit isn't known", async () => {
  const unknown = { ...shares, runs: [run("assumed", null)] };
  answers.set("/result?number=7", [
    { ...unknown, ...more, problems: ["SYNTHETIC change"], details: [detail("assumed")] },
  ]);
  await show({ result: "7" });
  expect(screen.getByText("This result no longer adds up")).toBeInTheDocument();
  expect(screen.getByText("SYNTHETIC change")).toBeInTheDocument();
  expect(screen.getByText("Not known")).toBeInTheDocument();
});

it("shows a failure as one, and never samples in its place", async () => {
  answers.set("/results", [{ problem: "Run `make migrate` first." }, 503]);
  const { unmount } = await show();
  expect(screen.getByText("Run `make migrate` first.")).toBeInTheDocument();
  expect(screen.queryByText(/Sample/)).not.toBeInTheDocument();
  unmount();
  answers.set("/results", [{ tests: [{}] }]);
  const second = await show();
  expect(screen.getByText(/engine isn’t answering/)).toBeInTheDocument();
  second.unmount();
  answers.set("/results", [{ tests: [] }]);
  await show();
  expect(screen.getByText(/No results yet/)).toBeInTheDocument();
});

it("keeps to samples anywhere but the owner's computer", async () => {
  vi.stubEnv("VERCEL", "1");
  const { unmount } = await show();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
  unmount();
  vi.stubEnv("VERCEL", "");
  host.name = "example.com";
  await show();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
  expect(engine).not.toHaveBeenCalled();
});
