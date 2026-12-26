// SYNTHETIC: every price here is made up
import { type Candle, candles, type Size, SIZES } from "../lib/candles";
import type { Bar } from "../lib/chart-data";
import { sampleCandles } from "../lib/sample-prices";
import {
  average,
  bands,
  convergence,
  extreme,
  pricesOf,
  strength,
  study,
  STUDY_NAMES,
  weighted,
} from "../lib/studies";

const closing = (...closes: number[]): Candle[] =>
  closes.map((close, index) => ({
    time: index * 60,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1,
  }));
const at = (text: string) => Date.parse(text) / 1000;
/** High, low and close are all 3 apart from the middle or on it, so the typical price is `middle`. */
const bar = (text: string, middle: number, volume: number | null): Bar => [
  at(text),
  middle,
  middle + 3,
  middle - 3,
  middle,
  volume,
];
const sessions = (bars: Bar[], size: Size) => pricesOf(bars, candles(bars, size), size).sessions;

it("averages only once there are enough prices", () => {
  expect(average([1, 2, 3, 7], 3)).toEqual([null, null, 2, 4]);
  // An unknown one starts it again
  expect(average([1, null, 2, 4, 6], 2)).toEqual([null, null, null, 3, 5]);
});

it("counts newer prices more in the other average", () => {
  // Starts at (1 + 2 + 3) / 3, then moves half of the way to each new price
  expect(weighted([1, 2, 3, 6, 2], 3)).toEqual([null, null, 2, 4, 3]);
});

it("puts the bands two standard deviations from the average", () => {
  // The average of 2, 4, 4, 4, 5, 5, 7 and 9 is 5, and they're 2 away from it on average
  const { upper, middle, lower } = bands(closing(2, 4, 4, 4, 5, 5, 7, 9), 8);
  expect([upper[7], middle[7], lower[7]]).toEqual([9, 5, 1]);
  expect(middle[6]).toBeNull();
});

it("measures how strong a rise is from 0 to 100", () => {
  const rising = closing(...Array.from({ length: 16 }, (_, index) => index));
  expect(strength(rising).slice(13)).toEqual([null, 100, 100]);
  expect(strength(closing(...Array.from({ length: 16 }, () => 5)))[15]).toBe(50);
  // Up 3 then down 1 averages 1.5 and 0.5, and up 1 makes those 1.25 and 0.25
  expect(strength(closing(10, 13, 12, 13), 2)).toEqual([null, null, 75, (100 * 1.25) / 1.5]);
});

it("starts MACD after 26 candles and its signal line 8 later", () => {
  const { line, signal, gap } = convergence(closing(...Array.from({ length: 40 }, (_, i) => i)));
  expect(line.findIndex((value) => value !== null)).toBe(25);
  expect(signal.findIndex((value) => value !== null)).toBe(33);
  // On a steady climb, each average trails by half of its length less one
  expect(line[39]).toBeCloseTo((26 - 12) / 2);
  expect(gap[39]).toBeCloseTo(0);
});

it("leaves a candle out of its own channel", () => {
  expect(extreme(closing(5, 9, 6, 20), 2, "high")).toEqual([null, null, 10, 10]);
  expect(extreme(closing(5, 9, 6, 20), 2, "low")).toEqual([null, null, 4, 5]);
});

describe("levels within a day", () => {
  const monday = [
    bar("2026-01-05T14:00:00Z", 500, 1000),
    bar("2026-01-05T14:30:00Z", 100, 10),
    bar("2026-01-05T14:35:00Z", 110, 30),
    bar("2026-01-05T14:55:00Z", 104, 0),
    bar("2026-01-05T15:00:00Z", 130, 40),
    bar("2026-01-05T21:00:00Z", 900, 1000),
  ];
  const tuesday = [
    bar("2026-01-06T14:30:00Z", 120, 5),
    // How much traded isn't known, so neither is VWAP from here
    bar("2026-01-06T14:35:00Z", 120, null),
    bar("2026-01-06T14:40:00Z", 120, 5),
  ];
  const found = sessions([...monday, ...tuesday], "5m");

  it("weighs VWAP by how much traded, in the main session only", () => {
    expect(found.map(({ vwap }) => vwap)).toEqual([
      null,
      100,
      107.5,
      107.5,
      (100 * 10 + 110 * 30 + 130 * 40) / 80,
      null,
      120,
      null,
      null,
    ]);
  });

  it("knows the opening range once 30 minutes are over", () => {
    expect(found[2].opening).toBeNull();
    expect(found[3].opening).toEqual({ high: 113, low: 97 });
    expect(found[4].opening).toEqual({ high: 113, low: 97 });
  });

  it("gives the session before, without its early and late trading", () => {
    expect(found[4].previous).toBeNull();
    expect(found[6].previous).toMatchObject({ high: 133, low: 97, close: 130 });
  });

  it("leaves out a first day that's cut short, and a session from too long ago", () => {
    const cut = sessions([...monday.slice(2), ...tuesday], "5m");
    expect(cut[0]).toEqual({ vwap: null, previous: null, opening: null });
    expect(cut[4].previous).toBeNull();
    const later = bar("2026-01-12T14:30:00Z", 100, 1);
    expect(sessions([...monday, later], "5m").at(-1)?.previous).toBeNull();
  });

  it("has none on daily candles", () => {
    const { bars } = sampleCandles("QQQ", "day");
    expect(sessions(bars, "1d").every(({ vwap, previous }) => !vwap && !previous)).toBe(true);
  });
});

it.each(STUDY_NAMES)("never uses a later price for %s", (name) => {
  const size = "15m";
  const { bars } = sampleCandles("QQQ", SIZES[size].base);
  const linesOf = (some: Bar[]) => study(name).lines(pricesOf(some, candles(some, size), size));
  const all = linesOf(bars);
  // Three bars make a candle, so each of these ends with a finished one
  for (const count of [90, 300, 600]) {
    const some = linesOf(bars.slice(0, count));
    some.forEach(({ values }, index) => {
      expect(values).toHaveLength(count / 3);
      expect(values).toEqual(all[index].values.slice(0, count / 3));
    });
  }
  expect(all.some(({ values }) => values.some((value) => value !== null))).toBe(true);
});
