// SYNTHETIC: every price here is made up
import {
  allBars,
  BASES,
  candles,
  firstOf,
  newYorkClock,
  SIZE_FOR,
  SIZE_NAMES,
  SIZES,
  type Stretch,
  stretchSchema,
  withNewest,
} from "../lib/candles";
import { type Bar, RANGES } from "../lib/chart-data";
import { tickText } from "../lib/chart-look";
import { sampleCandles } from "../lib/sample-prices";

const at = (text: string) => Date.parse(text) / 1000;
/** A bar that starts then, and closes one above its open. */
const bar = (text: string, open: number, volume: number | null = 10): Bar => [
  at(text),
  open,
  open + 2,
  open - 1,
  open + 1,
  volume,
];
const stretch = (bars: Bar[]): Stretch => ({ source: null, minutes: 1, bars, more: true });
const starts = (bars: Bar[], size: (typeof SIZE_NAMES)[number]) =>
  candles(bars, size).map(({ time }) => new Date(time * 1000).toISOString().slice(0, 16));

it("reads New York's clock in winter and in summer", () => {
  expect(newYorkClock(at("2026-01-07T14:30:00Z"))).toBe(at("2026-01-07T09:30:00Z"));
  expect(newYorkClock(at("2026-07-07T13:30:00Z"))).toBe(at("2026-07-07T09:30:00Z"));
  // The hour before the clocks go forward, and the hour after
  expect(newYorkClock(at("2026-03-08T06:59:00Z"))).toBe(at("2026-03-08T01:59:00Z"));
  expect(newYorkClock(at("2026-03-08T07:00:00Z"))).toBe(at("2026-03-08T03:00:00Z"));
});

it("joins minutes into two-minute candles without losing a price", () => {
  const bars = [
    bar("2026-01-07T14:29:00Z", 100),
    bar("2026-01-07T14:30:00Z", 110),
    bar("2026-01-07T14:31:00Z", 105),
    bar("2026-01-07T14:32:00Z", 107),
  ];
  expect(candles(bars, "2m")).toEqual([
    // The minute before the open stays out of the open's candle
    { time: at("2026-01-07T09:28:00Z"), open: 100, high: 102, low: 99, close: 101, volume: 10 },
    { time: at("2026-01-07T09:30:00Z"), open: 110, high: 112, low: 104, close: 106, volume: 20 },
    { time: at("2026-01-07T09:32:00Z"), open: 107, high: 109, low: 106, close: 108, volume: 10 },
  ]);
});

it("doesn't say how much traded in a candle when part of it is unknown", () => {
  const bars = [bar("2026-01-07T14:30:00Z", 100), bar("2026-01-07T14:31:00Z", 100, null)];
  expect(candles(bars, "2m")[0].volume).toBeNull();
  expect(candles(bars, "1m").map(({ volume }) => volume)).toEqual([10, null]);
});

it("counts hours from the open, and starts weeks on a Monday", () => {
  const half = ["14:30", "15:00", "15:30", "18:30", "20:30"].map((time) =>
    bar(`2026-01-07T${time}:00Z`, 100),
  );
  const today = (...times: string[]) => times.map((time) => `2026-01-07T${time}`);
  expect(starts(half, "1h")).toEqual(today("09:30", "10:30", "13:30", "15:30"));
  expect(starts(half, "4h")).toEqual(today("09:30", "13:30"));
  const days = ["2026-01-02", "2026-01-05", "2026-01-09", "2026-01-12"].map((day) =>
    bar(`${day}T15:00:00Z`, 100),
  );
  expect(starts(days, "1w")).toEqual(["2025-12-29T00:00", "2026-01-05T00:00", "2026-01-12T00:00"]);
});

it.each(SIZE_NAMES)("keeps the first, last, highest and lowest price in %s candles", (size) => {
  const { bars } = sampleCandles("QQQ", SIZES[size].base);
  const joined = candles(bars, size);
  expect(joined[0].open).toBe(bars[0][1]);
  expect(joined[joined.length - 1].close).toBe(bars[bars.length - 1][4]);
  expect(Math.max(...joined.map(({ high }) => high))).toBe(
    Math.max(...bars.map((each) => each[2])),
  );
  expect(Math.min(...joined.map(({ low }) => low))).toBe(Math.min(...bars.map((each) => each[3])));
  // The chart library needs times that only go up
  expect(joined.every(({ time }, index) => !index || time > joined[index - 1].time)).toBe(true);
});

it.each(RANGES)("starts %s with few enough candles to read on a phone", (range) => {
  const size = SIZE_FOR[range];
  const all = candles(sampleCandles("QQQ", SIZES[size].base).bars, size);
  const shown = all.length - firstOf(all, range);
  expect(shown).toBeGreaterThan(25);
  expect(shown).toBeLessThanOrEqual(170);
});

it.each(BASES)("goes back through every made-up %s bar once", (base) => {
  const seen: Stretch[] = [];
  let before: number | undefined;
  do {
    seen.push(stretchSchema.parse(sampleCandles("SPY", base, before)));
    before = seen[seen.length - 1].bars[0][0];
  } while (seen[seen.length - 1].more && seen.length < 5);
  const count = seen.reduce((sum, { bars }) => sum + bars.length, 0);
  expect(allBars(seen)).toHaveLength(count);
});

describe("putting in the newest prices", () => {
  const old = [
    stretch([bar("2026-01-07T15:00:00Z", 1), bar("2026-01-07T15:01:00Z", 2)]),
    stretch([bar("2026-01-07T14:59:00Z", 0)]),
  ];

  it("replaces what changed and keeps everything older", () => {
    const newest = stretch([bar("2026-01-07T15:01:00Z", 9), bar("2026-01-07T15:02:00Z", 3)]);
    expect(allBars(withNewest(old, newest)).map((each) => each[1])).toEqual([0, 1, 9, 3]);
  });

  it("starts again after a gap, and changes nothing without prices", () => {
    const later = stretch([bar("2026-01-08T15:00:00Z", 5)]);
    expect(withNewest(old, later)).toEqual([later]);
    expect(withNewest(old, stretch([]))).toBe(old);
  });
});

it("names years, months, days and times under the chart", () => {
  const clock = at("2026-01-07T09:30:00Z");
  expect([0, 1, 2, 3].map((type) => tickText(clock, type))).toEqual([
    "2026",
    "Jan",
    "7 Jan",
    "09:30",
  ]);
});
