// SYNTHETIC: every price here is made up
import { type Candle, candles, type Size, SIZES } from "../lib/candles";
import type { Bar } from "../lib/chart-data";
import { sampleCandles } from "../lib/sample-prices";
import {
  crossings,
  finished,
  signalsOf,
  STRATEGY_NAMES,
  strategy,
  worksOn,
} from "../lib/strategies";
import { pricesOf } from "../lib/studies";

const at = (text: string) => Date.parse(text) / 1000;
const LATER = at("2026-02-01T00:00:00Z");
const buy = (index: number) => ({ index, side: "buy" });
const sell = (index: number) => ({ index, side: "sell" });

/** Five-minute bars from 09:30 in New York, each a point wide either side of its close. */
const session = (day: string, closes: number[]): Bar[] =>
  closes.map((close, index) => [
    at(`${day}T14:30:00Z`) + index * 300,
    close,
    close + 1,
    close - 1,
    close,
    10,
  ]);
const signals = (name: (typeof STRATEGY_NAMES)[number], bars: Bar[], readAt = LATER) =>
  signalsOf(name, pricesOf(bars, candles(bars, "5m"), "5m"), readAt);

it("finds where one line crosses another, and not where they only touch", () => {
  expect(crossings([1, 3, 3, 1], [2, 2, 2, 2])).toEqual([buy(1), sell(3)]);
  expect(crossings([1, 2, 1, 2, 3], [2, 2, 2, 2, 2])).toEqual([buy(4)]);
  expect(crossings([1, null, 3], [2, 2, 2])).toEqual([]);
  expect(crossings([1, 3], [2, 2], (index) => index === 1)).toEqual([]);
});

it("marks the first close each way out of the opening range", () => {
  const range = [100, 100, 100, 100, 100, 100];
  const first = session("2026-01-05", [...range, 101, 102, 103, 98, 104]);
  const next = session("2026-01-06", [...range, 90]);
  expect(signals("opening", [...first, ...next])).toEqual([buy(7), sell(9), sell(17)]);
});

it("compares the close with VWAP, and starts again each day", () => {
  const first = session("2026-01-05", [100, 98, 105]);
  const next = session("2026-01-06", [50, 49]);
  // VWAP is 100, 99, 101. The next day opens far lower, which isn't a cross
  expect(signals("vwap", [...first, ...next])).toEqual([buy(2)]);
});

it("buys a new high, and only sells what it bought", () => {
  const flat = Array.from({ length: 21 }, () => 100);
  const bars = session("2026-01-05", [...flat, 90, 102, 103, ...flat.slice(0, 11), 80, 79]);
  expect(signals("channel", bars)).toEqual([buy(22), sell(35)]);
});

it("waits for RSI to come back", () => {
  const down = Array.from({ length: 20 }, (_, index) => 100 - index);
  const up = Array.from({ length: 30 }, (_, index) => 81 + index * 2);
  const back = Array.from({ length: 10 }, (_, index) => 139 - index * 4);
  const found = signals("rsi", session("2026-01-05", [...down, ...up, ...back]));
  expect(found.map(({ side }) => side)).toEqual(["buy", "sell"]);
  expect(found[0].index).toBeGreaterThan(19);
  expect(found[1].index).toBeGreaterThan(49);
});

it("never counts a candle that's still growing", () => {
  const bars = session("2026-01-05", [100, 98, 105]);
  // The last one covers 09:40 to 09:45 in New York, and its last minute needs time to arrive
  expect(signals("vwap", bars, at("2026-01-05T14:44:59Z"))).toEqual([]);
  expect(signals("vwap", bars, at("2026-01-05T14:45:30Z"))).toEqual([]);
  expect(signals("vwap", bars, at("2026-01-05T14:46:00Z"))).toEqual([buy(2)]);
});

it("ends a day at 16:00 and a week on Friday", () => {
  const candle = { time: at("2026-01-05T00:00:00Z") } as Candle;
  expect(finished(candle, "1d", at("2026-01-05T21:00:00Z"))).toBe(false);
  expect(finished(candle, "1d", at("2026-01-05T21:01:00Z"))).toBe(true);
  expect(finished(candle, "1w", at("2026-01-09T20:59:00Z"))).toBe(false);
  expect(finished(candle, "1w", at("2026-01-09T21:01:00Z"))).toBe(true);
});

it("gives no signals on candles that are too long for the rule", () => {
  expect(worksOn(strategy("opening"), "30m")).toBe(true);
  expect(worksOn(strategy("opening"), "1h")).toBe(false);
  expect(worksOn(strategy("vwap"), "1d")).toBe(false);
  const { bars } = sampleCandles("QQQ", "day");
  expect(signalsOf("vwap", pricesOf(bars, candles(bars, "1d"), "1d"), LATER)).toEqual([]);
});

it.each(STRATEGY_NAMES)("gives %s the same signals when later prices aren't there yet", (name) => {
  const size: Size = "15m";
  const { bars } = sampleCandles("SPY", SIZES[size].base);
  const found = (some: Bar[]) => signalsOf(name, pricesOf(some, candles(some, size), size), LATER);
  const all = found(bars);
  for (const count of [150, 300, 450, 600]) {
    expect(found(bars.slice(0, count))).toEqual(all.filter(({ index }) => index < count / 3));
  }
  if (name !== "golden") expect(all.length).toBeGreaterThan(0);
});
