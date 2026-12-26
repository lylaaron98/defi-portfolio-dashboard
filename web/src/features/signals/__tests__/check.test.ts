// SYNTHETIC: every price here is made up
import type { Bar } from "@/features/prices/lib/chart-data";
import { sampleCandles } from "@/features/prices/lib/sample-prices";
import { type Moment, next, preview, read, type Standing, toSay } from "../lib/check";
import { type Monitor, monitorSchema, type Rule, ruleSchema, sentence } from "../lib/monitors";

const above = { kind: "price", way: "above", price: 100 } as const;
const falls = { kind: "move", way: "falls", percent: 1, minutes: 30 } as const;
/** 9:30 in New York on Monday 5 January 2026. */
const OPEN = Date.UTC(2026, 0, 5, 14, 30) / 1000;
const DAY = 86_400;

/** What's said as the prices go by, a minute apart. */
function run(
  rule: Exclude<Rule, { kind: "strategy" }>,
  prices: number[],
  warn = false,
  start: Standing | null = null,
) {
  const points: Moment[] = [];
  let standing = start;
  return prices.map((price, index) => {
    points.push({ at: OPEN + index * 60, price });
    const now = next({ rule, warn }, standing, read(rule, points, null)!);
    const said = toSay(rule, standing, now);
    standing = now;
    return said ?? now.phase.toUpperCase();
  });
}

/** One bar every 5 minutes from the open, for each day's closing prices. */
const days = (...all: number[][]): Bar[] =>
  all.flatMap((closes, day) =>
    closes.map((close, index): Bar => {
      const at = OPEN + day * DAY + index * 300;
      return [at, close, close, close, close, 1000];
    }),
  );

describe("when a monitor alerts", () => {
  it("alerts once past a price, and again only after it has gone back by 0.1%", () => {
    expect(run(above, [99, 100, 100.01, 102, 99.95, 100.5, 99.8, 100.1])).toEqual([
      "OK",
      "OK",
      "alert",
      "ALERT",
      "ALERT",
      "ALERT",
      "ok",
      "alert",
    ]);
  });

  it("works the other way round for a fall", () => {
    const below = { ...above, way: "below" } as const;
    expect(run(below, [101, 99.99, 100.05, 100.2])).toEqual(["OK", "alert", "ALERT", "ok"]);
  });

  it("says nothing about a limit that was already passed when it was added", () => {
    expect(run(above, [105, 106, 99, 101])).toEqual(["PAST", "PAST", "OK", "alert"]);
  });

  it("warns within 0.5% only when asked to", () => {
    expect(run(above, [99, 99.6, 99.45, 99.3, 101], true)).toEqual([
      "OK",
      "warning",
      "WARNING",
      "OK",
      "alert",
    ]);
    expect(run(above, [99, 99.6])).toEqual(["OK", "OK"]);
  });

  it("measures a move from the highest price in the time given, and no earlier", () => {
    expect(run(falls, [100, 101, 100.2, 99.98, 99.9, 100.6])).toEqual([
      "OK",
      "OK",
      "OK",
      "alert",
      "ALERT",
      "ok",
    ]);
    // The high is more than 30 minutes old by the time the price is 1% under it
    const slow = [101, ...Array.from({ length: 31 }, () => 100.4), 99.9];
    expect(run(falls, slow)).not.toContain("alert");
  });

  it("notices a move either way", () => {
    const either = { ...falls, way: "either" } as const;
    expect(run(either, [100, 101])).toEqual(["OK", "alert"]);
    expect(run(either, [100, 99])).toEqual(["OK", "alert"]);
  });
});

describe("the preview", () => {
  const monitor = (rule: Rule, more: Partial<Monitor> = {}) => ({
    rule,
    warn: false,
    hourly: false,
    ...more,
  });
  const LATER = OPEN + 30 * DAY;

  it("compares with the day before, and starts each day afresh", () => {
    const rule: Rule = { kind: "level", way: "above", level: "previous-high" };
    const bars = days([10, 12, 11], [11, 12.5, 12.4], [12.2, 12.6, 12.6]);
    const found = preview(monitor(rule), bars, LATER)!;
    expect(found.days).toBe(2);
    // The third day is compared with 12.5, the second day's high
    expect(found.limits).toEqual([12, 12, 12, 12.5, 12.5, 12.5]);
    expect(found.alerts).toEqual([
      { at: OPEN + DAY + 600, price: 12.5 },
      { at: OPEN + 2 * DAY + 600, price: 12.6 },
    ]);
  });

  it("never takes a day's first price as crossing VWAP", () => {
    const rule: Rule = { kind: "level", way: "above", level: "vwap" };
    const found = preview(monitor(rule), days([10, 10], [10, 11, 9, 11]), LATER)!;
    expect(found.alerts.map(({ at }) => at)).toEqual([OPEN + DAY + 600, OPEN + DAY + 1200]);
  });

  it("leaves out alerts less than an hour after the last", () => {
    const bars = days([98, 98], [98, 101, 98, 101, ...Array(12).fill(98), 101]);
    expect(preview(monitor(above), bars, LATER)!.alerts).toHaveLength(3);
    const calmer = preview(monitor(above, { hourly: true }), bars, LATER)!;
    expect(calmer.alerts.map(({ at }) => (at - OPEN - DAY) / 300)).toEqual([2, 17]);
  });

  const { bars } = sampleCandles("QQQ", "5");
  const rules: Rule[] = [
    { kind: "move", way: "either", percent: 0.25, minutes: 60 },
    { kind: "level", way: "below", level: "vwap" },
    { kind: "level", way: "above", level: "opening-high" },
    { kind: "strategy", strategy: "averages", side: "buy", size: "5m" },
    { kind: "strategy", strategy: "averages", side: "sell", size: "15m" },
  ];
  it.each(rules)("gives the same alerts whether or not later prices are known: $kind", (rule) => {
    const end = (index: number) => bars[index][0] + 300;
    const all = preview(monitor(rule), bars, end(bars.length - 1) + DAY, 100)!.alerts;
    expect(all.length).toBeGreaterThan(0);
    for (const cut of [0.55, 0.7, 0.83].map((part) => Math.floor(bars.length * part))) {
      const known = preview(monitor(rule), bars.slice(0, cut + 1), end(cut), 100)!.alerts;
      expect(known).toEqual(all.filter(({ at }) => at <= end(cut)));
    }
  });

  it("has nothing to say with too few prices", () => {
    expect(preview(monitor(above), days([10, 11]), LATER)).toBeNull();
    const strategy: Rule = { kind: "strategy", strategy: "averages", side: "buy", size: "1h" };
    expect(preview(monitor(strategy), days([10, 11], [10, 11]), LATER)).toBeNull();
  });
});

describe("what can be watched", () => {
  it("is written as a sentence", () => {
    expect(sentence({ symbol: "QQQ", rule: falls })).toBe("QQQ falls 1% within 30 minutes");
    expect(sentence({ symbol: "SPY", rule: above })).toBe("SPY rises above $100.00");
    expect(
      sentence({ symbol: "SPY", rule: { kind: "level", way: "below", level: "previous-low" } }),
    ).toBe("SPY crosses below the previous day’s low");
  });

  it.each([
    { ...above, price: 0 },
    { ...above, price: 0.00001 },
    { ...falls, percent: 0.1 },
    { ...falls, minutes: 45 },
    { kind: "strategy", strategy: "averages", side: "buy", size: "1d" },
    { kind: "forecast" },
  ])("refuses %o", (rule) => {
    expect(ruleSchema.safeParse(rule).success).toBe(false);
  });

  it("keeps nothing it wasn't asked to", () => {
    const monitor = {
      id: crypto.randomUUID(),
      symbol: "QQQ",
      rule: above,
      warn: true,
      hourly: false,
      on: true,
      mutedUntil: null,
    };
    expect(monitorSchema.parse({ ...monitor, last: 101.5 })).toEqual(monitor);
  });
});
