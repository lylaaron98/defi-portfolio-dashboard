import { z } from "zod";
import { type Bar, barSchema, newYorkDate, type Range, time } from "./chart-data";

/** The lengths prices are asked for in. Every candle is one of these, or a few of them joined. */
export const BASES = ["1", "5", "30", "day"] as const;
export type Base = (typeof BASES)[number];
export const MINUTES: Record<Base, number | null> = { 1: 1, 5: 5, 30: 30, day: null };

const day = { minutes: null, base: "day" } as const;
export const SIZES = {
  "1m": { label: "1m", covers: "a minute", minutes: 1, base: "1" },
  "2m": { label: "2m", covers: "2 minutes", minutes: 2, base: "1" },
  "3m": { label: "3m", covers: "3 minutes", minutes: 3, base: "1" },
  "5m": { label: "5m", covers: "5 minutes", minutes: 5, base: "5" },
  "10m": { label: "10m", covers: "10 minutes", minutes: 10, base: "5" },
  "15m": { label: "15m", covers: "15 minutes", minutes: 15, base: "5" },
  "30m": { label: "30m", covers: "30 minutes", minutes: 30, base: "30" },
  "1h": { label: "1h", covers: "an hour", minutes: 60, base: "30" },
  "4h": { label: "4h", covers: "4 hours", minutes: 240, base: "30" },
  "1d": { label: "1D", covers: "a day", ...day },
  "1w": { label: "1W", covers: "a week", ...day },
} as const satisfies Record<
  string,
  { label: string; covers: string; minutes: number | null; base: Base }
>;
export type Size = keyof typeof SIZES;
export const SIZE_NAMES = Object.keys(SIZES) as Size[];

/** The candles each time range starts with: few enough to read on a phone. */
export const SIZE_FOR: Record<Range, Size> = {
  "1d": "5m",
  "1w": "30m",
  "1m": "1h",
  "6m": "1d",
  "1y": "1w",
  "2y": "1w",
};

/** One stretch of prices. Asking for what's before its first bar gives the stretch before it. */
export const stretchSchema = z.object({
  /** Where the prices came from, or null when they're made up for the public site. */
  source: z.string().nullable(),
  /** True when newer prices keep arriving at the source. */
  asked: z.boolean().optional(),
  /** How long each bar covers. Null means a day. */
  minutes: z.number().nullable(),
  bars: z.array(barSchema),
  /** True when there are older prices. */
  more: z.boolean(),
});
export type Stretch = z.infer<typeof stretchSchema>;

export const HOUR = 3600;
export const DAY = 86_400;
const offsets = new Map<number, number>();

/**
 * New York's clock, written as if it were UTC, in seconds since 1970. The chart library only knows
 * UTC, and this puts its days and hours where New York's are.
 */
export function newYorkClock(at: number) {
  // Clocks only change on the hour, and asking for the time zone is slow
  const hour = Math.floor(at / HOUR);
  let offset = offsets.get(hour);
  if (offset === undefined) {
    const start = hour * HOUR;
    offset = Date.parse(`${newYorkDate(start)}T${time(start)}:00Z`) / 1000 - start;
    offsets.set(hour, offset);
  }
  return at + offset;
}

export interface Candle {
  /** When it starts, on New York's clock. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** How much traded, or null when any part of it isn't known. */
  volume: number | null;
}

export const OPENS = 9.5 * HOUR;

/** How long a candle lasts, in seconds. */
export const lengthOf = (size: Size) =>
  size === "1w" ? 7 * DAY : size === "1d" ? DAY : SIZES[size].minutes * 60;

/** When the candle a bar belongs to starts. They're counted from 09:30, so none crosses the open. */
export function startOf(at: number, size: Size) {
  const clock = newYorkClock(at);
  const today = Math.floor(clock / DAY);
  const { minutes } = SIZES[size];
  if (minutes !== null) {
    const opens = today * DAY + OPENS;
    const length = minutes * 60;
    return opens + Math.floor((clock - opens) / length) * length;
  }
  // 1970 began on a Thursday, and a week is named after its Monday
  return (size === "1w" ? today - ((today + 3) % 7) : today) * DAY;
}

/** Joins bars, oldest first, into candles of one length. The latest can still be unfinished. */
export function candles(bars: Bar[], size: Size): Candle[] {
  const found: Candle[] = [];
  for (const [at, open, high, low, close, volume = null] of bars) {
    const start = startOf(at, size);
    const last = found[found.length - 1];
    if (last?.time === start) {
      last.high = Math.max(last.high, high);
      last.low = Math.min(last.low, low);
      last.close = close;
      last.volume = last.volume === null || volume === null ? null : last.volume + volume;
    } else {
      found.push({ time: start, open, high, low, close, volume });
    }
  }
  return found;
}

/** Every bar once, oldest first. `stretches` starts with the latest. */
export function allBars(stretches: Stretch[]): Bar[] {
  const found: Bar[] = [];
  for (const { bars } of [...stretches].reverse()) {
    const last = found[found.length - 1]?.[0] ?? -Infinity;
    found.push(...bars.filter(([at]) => at > last));
  }
  return found;
}

/**
 * Puts newly read prices in with those already there. When there's a gap between the two, such as after
 * a night with the page open, it starts again from the new ones, so the chart never hides the gap.
 */
export function withNewest(stretches: Stretch[], newest: Stretch): Stretch[] {
  const [latest, ...older] = stretches;
  const first = newest.bars[0]?.[0];
  if (first === undefined) return stretches;
  if (!latest?.bars.length || first > latest.bars[latest.bars.length - 1][0]) return [newest];
  const kept = latest.bars.filter(([at]) => at < first);
  return [{ ...latest, bars: [...kept, ...newest.bars] }, ...older];
}

const LENGTHS: Record<Range, number> = {
  "1d": DAY,
  "1w": 7 * DAY,
  "1m": 31 * DAY,
  "6m": 183 * DAY,
  "1y": 366 * DAY,
  "2y": 731 * DAY,
};

/** The first candle of a time range, which ends at the last one. One day is that candle's own. */
export function firstOf(all: Candle[], range: Range) {
  const last = all[all.length - 1].time;
  const from = range === "1d" ? Math.floor(last / DAY) * DAY : last - LENGTHS[range] + 1;
  return all.findIndex((each) => each.time >= from);
}
