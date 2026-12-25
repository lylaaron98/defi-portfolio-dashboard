// SYNTHETIC: three made-up trades, worked out by hand
import { afterCosts, dailyTotals, runningTotal, spreadOf, summarise } from "../lib/results";
import type { Trade } from "../lib/types";

const trade = (id: string, day: string, bought: number, sold: number): Trade => ({
  id,
  day,
  boughtAt: 10,
  soldAt: 20,
  name: "TEST",
  bought,
  sold,
  shares: 100,
  gapCost: { narrow: 1, wide: 5 },
  fees: 2,
});
const TRADES = [
  trade("a", "2026-01-05", 10, 10.5), // +50, 47 after a narrow gap
  trade("b", "2026-01-06", 10, 9.8), // -20, -23
  trade("c", "2026-01-06", 10, 9.9), // -10, -13
];

it("takes the gap and the fees off each trade", () => {
  expect(afterCosts(TRADES[0], "narrow")).toBe(47);
  expect(afterCosts(TRADES[0], "wide")).toBe(43);
  expect(runningTotal(TRADES, "narrow")).toEqual([0, 47, 24, 11]);
});

it("sums a run up", () => {
  expect(summarise(TRADES, "narrow")).toEqual({
    trades: 3,
    before: 20,
    gapCost: 3,
    fees: 6,
    profit: 11,
    winRate: expect.closeTo(33.33, 2),
    averageGain: 47,
    averageLoss: -18,
    largestFall: -36,
    worstDay: { day: "2026-01-06", result: -36 },
    tooFew: true,
  });
});

it("has an answer for a run with no trades", () => {
  expect(summarise([], "wide")).toMatchObject({ profit: 0, winRate: 0, worstDay: null });
});

it("stops warning at 30 trades", () => {
  const many = Array.from({ length: 30 }, () => TRADES[0]);
  expect(summarise(many, "narrow").tooFew).toBe(false);
  expect(summarise(many.slice(1), "narrow").tooFew).toBe(true);
});

it("lines two runs up by day", () => {
  expect(dailyTotals([TRADES, [TRADES[1]], []], "narrow")).toEqual({
    days: ["2026-01-05", "2026-01-06"],
    totals: [
      [0, 47, 11],
      [0, 0, -23],
      [0, 0, 0],
    ],
  });
});

it("says how much of a result rests on its best trades", () => {
  expect(spreadOf(TRADES, "narrow")).toEqual({
    best: 47,
    worst: -23,
    longestLosing: 2,
    withoutBest: null,
  });
  const six = [...Array.from({ length: 5 }, () => TRADES[0]), TRADES[1]];
  expect(spreadOf(six, "narrow")).toMatchObject({ longestLosing: 1, withoutBest: -23 });
});
