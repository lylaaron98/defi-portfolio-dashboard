// SYNTHETIC: every holding and trade here is made up
import type { Kinds } from "../lib/fields";
import { backupOf, type Figures, figuresFrom, KEY, ownBook } from "../lib/figures";
import { gainOn, historyOf, holdingsFrom, runsFrom } from "../lib/own-pages";
import { amountsOf } from "@/features/portfolio/lib/holdings";

const { add, remove, update } = ownBook;

const holding = (more: Partial<Kinds["holdings"]> = {}): Kinds["holdings"] => ({
  name: "TEST",
  place: "Coins",
  amount: 2,
  currency: "USD",
  price: 100,
  paid: 90,
  asOf: "2026-01-05",
  account: "",
  note: "",
  ...more,
});
const trade = (more: Partial<Kinds["trades"]> = {}): Kinds["trades"] => ({
  simulation: "Test rule",
  day: "2026-01-05",
  boughtAt: "09:45",
  soldAt: "10:00",
  name: "TEST",
  bought: 10,
  sold: 11,
  shares: 5,
  fees: 1,
  note: "",
  ...more,
});
const simulation = (name = "Test rule", rule = ""): Kinds["simulations"] => ({
  name,
  market: "",
  start: 1000,
  rule,
});
const saved = (): Figures => figuresFrom(localStorage.getItem(KEY)!)!;

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("takes a loan off the total, and leaves a holding with no price out", () => {
  add("holdings", [
    holding(),
    holding({ place: "Loans", amount: 50, price: 1 }),
    holding({ price: null }),
  ]);
  expect(amountsOf(holdingsFrom(saved().holdings))).toEqual({ USD: 150 });
  expect(saved().holdings.map(gainOn)).toEqual([20, null, null]);
});

it("keeps one total for each day the holdings change", () => {
  vi.useFakeTimers({ now: new Date(2026, 0, 5, 12) });
  add("holdings", [holding()]);
  add("holdings", [holding()]);
  vi.setSystemTime(new Date(2026, 0, 6, 12));
  update("holdings", saved().holdings[0].id, holding({ price: 200, currency: "SGD" }));
  add("trades", [trade()]);
  expect(historyOf(saved())).toEqual([
    { day: "2026-01-05", amounts: { USD: 400 } },
    { day: "2026-01-06", amounts: { USD: 200, SGD: 400 } },
  ]);
});

it("puts new holdings in place of the old ones only when asked", () => {
  add("holdings", [holding({ name: "ONE" })]);
  add("holdings", [holding({ name: "TWO" })]);
  expect(saved().holdings).toHaveLength(2);
  add("holdings", [holding({ name: "THREE" })], true);
  expect(saved().holdings.map(({ name }) => name)).toEqual(["THREE"]);
});

it("keeps a simulation's trades with it when it's renamed, and removes them with it", () => {
  add("simulations", [simulation(), simulation("Other")]);
  add("trades", [trade({ simulation: "test RULE" }), trade({ simulation: "Other" })]);
  const { id } = saved().simulations[0];
  update("simulations", id, simulation("New name"));
  expect(saved().trades[0].simulation).toBe("New name");
  remove("simulations", id);
  expect(saved().trades.map((each) => each.simulation)).toEqual(["Other"]);
});

it("updates a simulation added twice instead of repeating it", () => {
  add("simulations", [simulation()]);
  add("simulations", [simulation("TEST RULE", "Changed")]);
  expect(saved().simulations).toHaveLength(1);
  expect(saved().simulations[0].rule).toBe("Changed");
});

it("groups trades by simulation in date order, even without its details", () => {
  add("simulations", [simulation("Empty")]);
  add("trades", [trade({ day: "2026-01-07" }), trade({ boughtAt: "" })]);
  const [empty, run] = runsFrom(saved());
  expect(empty.trades).toEqual([]);
  expect(run.own?.details).toBe(false);
  expect(run.trades.map(({ day, boughtAt }) => [day, boughtAt])).toEqual([
    ["2026-01-05", null],
    ["2026-01-07", 15],
  ]);
});

it("brings a backup back exactly", () => {
  add("holdings", [holding()]);
  add("trades", [trade()]);
  expect(figuresFrom(backupOf(saved()))).toEqual(saved());
});

it("reads figures saved before currencies, as US dollars with no date", () => {
  const { currency, asOf, account, ...before } = { ...holding(), id: "a" };
  const old = { version: 1, holdings: [before], simulations: [], trades: [] };
  expect(figuresFrom(JSON.stringify({ ...old, totals: { "2026-01-05": 200 } }))).toEqual({
    holdings: [{ ...before, currency, asOf: "", account }],
    simulations: [],
    trades: [],
    totals: { "2026-01-05": { USD: 200 } },
  });
  expect(asOf).toBe("2026-01-05");
  expect(figuresFrom(JSON.stringify({ ...old, totals: { "2026-01-05": "200" } }))).toBeNull();
});

it.each([
  ["isn't a backup", () => "hello"],
  ["is from another version", () => backupOf(saved()).replace('"version":2', '"version":3')],
  ["has a number that isn't one", () => backupOf(saved()).replace('"amount":2', '"amount":"2"')],
  ["has a currency that doesn't exist", () => backupOf(saved()).replace('"USD"', '"XXX"')],
  ["has a kind that doesn't exist", () => backupOf(saved()).replace("Coins", "Rocks")],
  ["has lost a part", () => backupOf(saved()).replace('"trades"', '"other"')],
])("refuses a file that %s", (_, make) => {
  add("holdings", [holding()]);
  expect(figuresFrom(make())).toBeNull();
});

it("never writes over something it can't read", () => {
  localStorage.setItem(KEY, "damaged");
  expect(add("holdings", [holding()])).toBe(false);
  expect(localStorage.getItem(KEY)).toBe("damaged");
});

it("says so when the browser won't save", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  expect(add("holdings", [holding()])).toBe(false);
});
