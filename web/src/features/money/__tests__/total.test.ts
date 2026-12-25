// SYNTHETIC: every holding and rate here is made up
import { RATES } from "@/test/rates";
import { money, signedMoney } from "../lib/show";
import {
  type Counted,
  groupsOf,
  linesOf,
  ratesAreOld,
  riskOf,
  sumOf,
  warningsOf,
} from "../lib/total";

const TODAY = "2026-01-10";

let next = 0;
const holding = (more: Partial<Counted> = {}): Counted => ({
  id: String((next += 1)),
  name: "TEST",
  place: "Shares and options",
  amount: 10,
  price: 10,
  currency: "USD",
  account: "Broker A",
  asOf: TODAY,
  ...more,
});

it("adds up several currencies in the one asked for, less what's owed", () => {
  const lines = linesOf(
    [
      holding(),
      holding({ currency: "EUR" }),
      holding({ currency: "SGD", place: "Cash", price: 1 }),
      holding({ currency: "SGD", place: "Loans", amount: -50, price: 1 }),
    ],
    "SGD",
    RATES,
  );
  expect(lines.map(({ value }) => value)).toEqual([150, 300, 10, -50]);
  expect(sumOf(lines)).toMatchObject({ total: 410, owned: 460, owed: 50 });
});

it("leaves out and counts what has no price or no rate", () => {
  const holdings = [holding(), holding({ price: null }), holding({ currency: "SGD" })];
  expect(sumOf(linesOf(holdings, "SGD", null))).toMatchObject({
    total: 100,
    noPrice: 1,
    noRate: 1,
  });
  expect(sumOf(linesOf([holding()], "SGD", null)).total).toBeNull();
});

it("adds up the same thing held in two accounts", () => {
  const lines = linesOf(
    [
      holding(),
      holding({ name: "test ", account: "Broker B" }),
      holding({ name: "OTHER", price: 15 }),
      holding({ name: "Savings", place: "Cash", amount: 650, price: 1 }),
    ],
    "USD",
    RATES,
  );
  expect(groupsOf(lines, ({ name }) => name)[1]).toEqual({ name: "TEST", value: 200 });
  expect(riskOf(lines, "USD").biggest).toEqual({
    name: "TEST",
    value: 200,
    share: 20,
    places: 2,
  });
  expect(riskOf(lines, "USD").abroad).toBe(0);
  expect(riskOf(lines, "SGD").abroad).toBe(1000);
});

it("has no biggest holding when there's only cash, and doesn't divide by nothing", () => {
  expect(riskOf(linesOf([holding({ place: "Cash" })], "USD", RATES), "USD").biggest).toBeNull();
  expect(riskOf([], "USD")).toEqual({ biggest: null, abroad: 0, owedShare: null });
});

it("names old and undated figures, and gives balances longer than prices", () => {
  const warnings = warningsOf(
    [
      holding({ name: "fresh", asOf: "2026-01-03" }),
      holding({ name: "undated", asOf: "" }),
      holding({ name: "old", asOf: "2026-01-02" }),
      holding({ name: "statement", place: "Cash", asOf: "2025-12-06" }),
      holding({ name: "unpriced", price: null }),
    ],
    TODAY,
  );
  expect(warnings.map((each) => [each.holding.name, each.kind, each.days])).toEqual([
    ["unpriced", "no price", null],
    ["old", "old", 8],
    ["undated", "no date", null],
  ]);
  expect(ratesAreOld(RATES, TODAY)).toBe(false);
  expect(ratesAreOld(RATES, "2026-01-17")).toBe(true);
});

it("never shows two kinds of dollar the same way", () => {
  expect(money(-5, "SGD")).toBe("−S$5.00");
  expect(money(5, "USD")).toBe("$5.00");
  expect(signedMoney(5, "HKD")).toBe("+HKD 5.00");
});
