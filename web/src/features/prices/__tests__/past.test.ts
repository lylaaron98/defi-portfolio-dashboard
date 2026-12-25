// SYNTHETIC: every price here is made up
import { averages, candles } from "../lib/candles";
import type { Bar } from "../lib/chart-data";
import {
  dayPrices,
  falls,
  gains,
  likelySplit,
  monthly,
  moves,
  together,
  usualMove,
} from "../lib/past";
import { samplePrices } from "../lib/sample-prices";

const days = (prices: Record<string, number>) =>
  Object.entries(prices).map(([day, price]) => ({ day, price }));

it("takes the last price of each New York day", () => {
  // The second bar is 20:30 in New York, which is already the next day in UTC
  const at = (text: string) => Date.parse(text) / 1000;
  const bars: Bar[] = [
    [at("2026-01-06T15:00Z"), 1, 1, 1, 10],
    [at("2026-01-07T01:30Z"), 1, 1, 1, 11],
    [at("2026-01-07T15:00Z"), 1, 1, 1, 12],
  ];
  expect(dayPrices(bars)).toEqual(days({ "2026-01-06": 11, "2026-01-07": 12 }));
});

it("measures each gain from the last price on or before its date, and leaves out what it can't", () => {
  const found = gains(
    days({ "2026-01-30": 80, "2026-02-27": 100, "2026-03-25": 125, "2026-03-31": 110 }),
  );
  // A month before 31 March is 28 February, a Saturday
  expect(found.map(({ name, from }) => [name, from])).toEqual([
    ["1 week", "2026-02-27"],
    ["1 month", "2026-02-27"],
  ]);
  expect(found[1].change).toBeCloseTo(10);
});

it("finds the worst fall, and when it was made up", () => {
  const prices = days({ a: 100, b: 120, c: 90, d: 110, e: 121, f: 115 });
  const { below, worst } = falls(prices);
  expect(worst).toMatchObject({ from: { day: "b" }, to: { day: "c" }, back: "e" });
  expect(worst!.change).toBeCloseTo(-25);
  expect(below[0]).toBe(0);
  expect(below[3]).toBeCloseTo(-8.333);
  expect(falls(days({ a: 1, b: 2 })).worst).toBeNull();
  expect(falls(days({ a: 2, b: 1 })).worst!.back).toBeNull();
});

it("works out a usual day, months and likely splits", () => {
  const prices = days({
    "2026-01-30": 100,
    "2026-02-02": 110,
    "2026-02-27": 99,
    "2026-03-02": 198,
  });
  expect(usualMove(moves(prices))).toBeCloseTo(40);
  expect(monthly(prices).map(({ month, change }) => [month, Math.round(change)])).toEqual([
    ["2026-02", -1],
    ["2026-03", 100],
  ]);
  expect(likelySplit(prices)?.day).toBe("2026-03-02");
  expect(likelySplit(prices.slice(0, 3))).toBeNull();
});

it("compares two shares only on days both have", () => {
  const found = together(
    days({ a: 100, b: 110, c: 121, d: 60 }),
    days({ a: 50, c: 55, d: 66, e: 1 }),
  );
  expect(found.days).toEqual(["a", "c", "d"]);
  expect(found.changes[0].map(Math.round)).toEqual([0, 21, -40]);
  expect(found.changes[1].map(Math.round)).toEqual([0, 10, 32]);
  expect(found.sameWay).toBe(50);
});

it("joins bars into few enough candles without losing a price", () => {
  for (const range of ["1d", "1w", "1m", "6m", "1y", "2y"] as const) {
    const { bars, minutes } = samplePrices("QQQ", range);
    const joined = candles(bars, minutes).bars;
    expect(joined.length).toBeLessThanOrEqual(150);
    expect(joined[0][1]).toBe(bars[0][1]);
    expect(joined[joined.length - 1][4]).toBe(bars[bars.length - 1][4]);
    const highest = (all: Bar[]) => Math.max(...all.map((bar) => bar[2]));
    const lowest = (all: Bar[]) => Math.min(...all.map((bar) => bar[3]));
    expect([highest(joined), lowest(joined)]).toEqual([highest(bars), lowest(bars)]);
  }
  expect(candles(samplePrices("QQQ", "2y").bars, null).covers).toBe("a week");
  expect(candles(samplePrices("QQQ", "1w").bars, 5).covers).toBe("15 minutes");
});

it("averages only once there are enough prices", () => {
  const bars = [1, 2, 3, 7].map((close, at): Bar => [at, close, close, close, close]);
  expect(averages(bars, 3)).toEqual([null, null, 2, 4]);
});
