import { type Base, MINUTES, type Stretch } from "./candles";
import type { Bar, ChartData, PriceSymbol, Range } from "./chart-data";

/*
 * SYNTHETIC: made-up prices for the public site, set near 100 so nobody takes them for real ones.
 * They come from a few waves added together, so every range agrees with the others.
 */
const LAST_DAY = Date.UTC(2026, 0, 7);
const DAY = 86_400_000;
export const SESSION = 390;
/** 09:30 in New York in winter. */
const OPENS = 14.5 * 3600;

const SHAPE = {
  QQQ: { base: 96, rise: 0.028, shift: 0 },
  SPY: { base: 104, rise: 0.019, shift: 2 },
};

const LENGTHS: Record<Range, { days: number; minutes: number }> = {
  "1d": { days: 1, minutes: 1 },
  "1w": { days: 5, minutes: 5 },
  "1m": { days: 21, minutes: 30 },
  "6m": { days: 126, minutes: SESSION },
  "1y": { days: 252, minutes: SESSION },
  "2y": { days: 504, minutes: SESSION },
};

/** `minute` counts trading minutes back from the end of the last day, so it's below zero. */
export function samplePrice(symbol: PriceSymbol, minute: number) {
  const { base, rise, shift } = SHAPE[symbol];
  const days = minute / SESSION;
  const waves =
    3.2 * Math.sin(days / 31 + shift) +
    1.4 * Math.sin(days / 7.3 + shift * 2) +
    0.6 * Math.sin(days * 1.9 + shift) +
    0.22 * Math.sin(minute / 37 + shift) +
    0.09 * Math.sin(minute / 8.3 + 3 * Math.sin(minute / 29)) +
    0.05 * Math.sin(minute * 1.7 + shift);
  return Math.round((base + 14 + days * rise + waves) * 100) / 100;
}

/** Made-up shares traded in a stretch: most near the open and the close, like a real day. */
function sampleVolume(symbol: PriceSymbol, first: number, minutes: number) {
  const share = (at: number) => {
    const middle = ((((at % SESSION) + SESSION) % SESSION) / SESSION - 0.5) * 2;
    return 600 + 1800 * middle ** 2 + 500 * (1 + Math.sin(at * 2.3 + SHAPE[symbol].shift));
  };
  const step = Math.max(minutes / 30, 1);
  let sum = 0;
  for (let at = first; at < first + minutes; at += step) sum += share(at) * step;
  return Math.round(sum);
}

/** The last weekdays, oldest first, as the time each session opens. */
export function sampleSessions(count: number) {
  const found: number[] = [];
  for (let day = LAST_DAY; found.length < count; day -= DAY) {
    if (new Date(day).getUTCDay() % 6 !== 0) found.unshift(day / 1000 + OPENS);
  }
  return found;
}

/** One session's bars. `index` counts back from the last session, which is -1. */
function sessionBars(symbol: PriceSymbol, opens: number, index: number, minutes: number) {
  return Array.from({ length: SESSION / minutes }, (_, bar): Bar => {
    const first = index * SESSION + bar * minutes;
    const step = Math.max(minutes / 30, 1);
    const inside = [samplePrice(symbol, first), samplePrice(symbol, first + minutes)];
    for (let at = first + step; at < first + minutes; at += step)
      inside.push(samplePrice(symbol, at));
    return [
      opens + bar * minutes * 60,
      inside[0],
      Math.max(...inside),
      Math.min(...inside),
      inside[1],
      sampleVolume(symbol, first, minutes),
    ];
  });
}

export function samplePrices(symbol: PriceSymbol, range: Range): ChartData {
  const { days, minutes } = LENGTHS[range];
  return {
    source: null,
    minutes: minutes === SESSION ? null : minutes,
    bars: sampleSessions(days).flatMap((opens, index) =>
      sessionBars(symbol, opens, index - days, minutes),
    ),
    closes: [
      { day: "2026-01-07", price: samplePrice(symbol, 0) },
      { day: "2026-01-06", price: samplePrice(symbol, -SESSION) },
    ],
  };
}

/** How many sessions one stretch of candles covers. */
const STRETCH: Record<Base, number> = { 1: 3, 5: 10, 30: 45, day: 504 };
const MOST_SESSIONS = 504;

/** The latest stretch of made-up candles that starts before a time. */
export function sampleCandles(symbol: PriceSymbol, base: Base, before = Infinity): Stretch {
  const sessions = sampleSessions(MOST_SESSIONS)
    .map((opens, index) => ({ opens, index: index - MOST_SESSIONS }))
    .filter(({ opens }) => opens < before);
  const shown = sessions.slice(-STRETCH[base]);
  const minutes = MINUTES[base];
  return {
    source: null,
    minutes,
    bars: shown
      .flatMap(({ opens, index }) => sessionBars(symbol, opens, index, minutes ?? SESSION))
      .filter(([at]) => at < before),
    more: sessions.length > shown.length,
  };
}
