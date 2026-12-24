// SYNTHETIC: every price here is made up
import { addQuote } from "../hooks/use-live-prices";
import {
  type ChartData,
  chartSchema,
  closeBefore,
  percent,
  pointsToDraw,
  RANGES,
} from "../lib/chart-data";
import { samplePrices } from "../lib/sample-prices";
import { dateLabels, scaleFor } from "../lib/scale";

const at = (text: string) => Date.parse(text) / 1000;

const chart: ChartData = {
  source: "massive",
  minutes: 1,
  bars: [
    [at("2026-12-23T20:58:00Z"), 100, 101, 99, 100],
    [at("2026-12-23T20:59:00Z"), 100, 101, 99, 101],
  ],
  closes: [
    { day: "2026-12-23", price: 101 },
    { day: "2026-12-22", price: 98 },
  ],
};

it("compares a price with the 16:00 before its own New York day", () => {
  expect(closeBefore(chart, at("2026-12-23T20:59:00Z"))?.price).toBe(98);
  // Still the 23rd in New York, though not in UTC
  expect(closeBefore(chart, at("2026-12-24T00:59:00Z"))?.price).toBe(98);
  expect(closeBefore(chart, at("2026-12-24T14:30:00Z"))?.price).toBe(101);
});

it("adds only the live prices that are newer than the stored ones", () => {
  const live = [
    { at: at("2026-12-23T20:59:00Z"), price: 500, live: true },
    { at: at("2026-12-24T14:30:00Z"), price: 102, live: true },
    { at: at("2026-12-24T14:31:00Z"), price: 103, live: true },
  ];
  expect(pointsToDraw(chart, "1d", live).map(({ price }) => price)).toEqual([100, 101, 102, 103]);
  expect(pointsToDraw(chart, "1y", live).map(({ price }) => price)).toEqual([100, 101, 103]);
});

it("keeps the last live price of each minute", () => {
  const quote = (seconds: number, last: number | null) => ({
    symbol: "QQQ" as const,
    last,
    lastAt: last === null ? null : 1798016400 + seconds,
    bid: 1,
    ask: 2,
  });
  const quotes = [quote(0, null), quote(1, 100), quote(59, 101), quote(60, 102)];
  const { QQQ } = quotes.reduce(addQuote, {});
  expect(QQQ?.trail.map(({ price }) => price)).toEqual([101, 102]);
  expect(QQQ?.quote.last).toBe(102);
});

it("never shows a minus sign on no change", () => {
  expect(percent(100, 99.999).text).toBe("0.00%");
  expect(percent(100, 101).text).toBe("+1.00%");
  expect(percent(100, 99).text).toBe("-1.00%");
});

it.each(RANGES)("has sample prices for %s that look like the engine's", (range) => {
  const sample = samplePrices("SPY", range);
  chartSchema.parse(sample);
  expect(sample.source).toBeNull();
  for (const [, open, high, low, close] of sample.bars) {
    expect(high).toBeGreaterThanOrEqual(Math.max(open, close));
    expect(low).toBeLessThanOrEqual(Math.min(open, close));
  }
  expect(sample.bars[sample.bars.length - 1][4]).toBe(sample.closes[0].price);
});

it.each(RANGES)("labels the %s chart without crowding it", (range) => {
  const points = pointsToDraw(samplePrices("QQQ", range), range, []);
  const labels = dateLabels(points, range);
  expect(labels.length).toBeGreaterThanOrEqual(1);
  expect(labels.length).toBeLessThanOrEqual(8);
  const { low, high, ticks } = scaleFor(points.map(({ price }) => price));
  expect(ticks.length).toBeGreaterThanOrEqual(2);
  expect(ticks.length).toBeLessThanOrEqual(6);
  expect(ticks.every((tick) => tick >= low && tick <= high)).toBe(true);
});

it("copes with a price that never moved", () => {
  expect(scaleFor([100, 100]).ticks).toContain(100);
});
