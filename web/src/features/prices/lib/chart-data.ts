import { z } from "zod";
import { COINS } from "./coins";

export const SYMBOLS = ["QQQ", "SPY"] as const;
export type PriceSymbol = (typeof SYMBOLS)[number];

export const RANGES = ["1d", "1w", "1m", "6m", "1y", "2y"] as const;
export type Range = (typeof RANGES)[number];

/**
 * When it starts, in seconds since 1970, then its open, high, low and close. Candles also say how much
 * traded, or null when the source doesn't.
 */
export const barSchema = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number().nullable().optional(),
]);
export type Bar = z.infer<typeof barSchema>;

export const chartSchema = z.object({
  /** Where the prices came from, or null when they're made up for the public site. */
  source: z.string().nullable(),
  /** True when live prices come from the visitor's own source, which any US share can be asked of. */
  asked: z.boolean().optional(),
  /** How long each bar covers. Null means a day. */
  minutes: z.number().nullable(),
  bars: z.array(barSchema).min(1),
  /** The last two days' prices at 4 pm, newest first. `day` is the date in New York. */
  closes: z.array(z.object({ day: z.string(), price: z.number() })),
});
export type ChartData = z.infer<typeof chartSchema>;

export const problemSchema = z.object({ problem: z.string() });

/** A US share or fund, such as AAPL or BRK.B. */
export const symbolSchema = z.string().regex(/^[A-Z]{1,6}(\.[A-Z]{1,2})?$/);

export const isSample = (symbol: string): symbol is PriceSymbol =>
  SYMBOLS.some((each) => each === symbol);

/** Anything with a live price: a US share, a fund or a coin. */
export const pricedSchema = z.union([symbolSchema, z.enum(COINS)]);

export const quoteSchema = z.object({
  symbol: pricedSchema,
  last: z.number().nullable(),
  lastAt: z.number().nullable(),
  bid: z.number().nullable(),
  ask: z.number().nullable(),
  /** The latest 4 pm price from before the day of `last`. */
  before: z.number().nullish(),
});
export type Quote = z.infer<typeof quoteSchema>;

/** One place on the line: when, and the price then. */
export interface Point {
  at: number;
  price: number;
  live?: boolean;
}

/** Stored prices, then the live ones that are newer. Only the one-day chart keeps every live minute. */
export function pointsToDraw(chart: ChartData, range: Range, live: Point[]): Point[] {
  const stored = chart.bars.map(([at, , , , close]) => ({ at, price: close }));
  const newer = live.filter(({ at }) => at > stored[stored.length - 1].at);
  return [...stored, ...(range === "1d" ? newer : newer.slice(-1))];
}

/** The latest 4 pm price from before the day `at` falls on, which is what a day's change is from. */
export function closeBefore(chart: ChartData, at: number) {
  const today = newYorkDate(at);
  return chart.closes.find(({ day }) => day < today);
}

const inNewYork = (options: Intl.DateTimeFormatOptions, locale = "en-GB") => {
  const format = new Intl.DateTimeFormat(locale, { timeZone: "America/New_York", ...options });
  return (at: number) => format.format(at * 1000);
};

/** Such as 2026-01-07, so that dates sort in order. */
export const newYorkDate = inNewYork(
  { year: "numeric", month: "2-digit", day: "2-digit" },
  "en-CA",
);
export const time = inNewYork({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const day = inNewYork({ day: "numeric", month: "short" });
export const dayAndYear = inNewYork({ day: "numeric", month: "short", year: "numeric" });
export const month = inNewYork({ month: "short", year: "numeric" });

/** A date such as 2026-01-07 as 7 Jan. Noon is the same date in New York. */
export const dayNamed = (date: string) => day(Date.parse(`${date}T17:00:00Z`) / 1000);

const dollarFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const dollars = (price: number) => dollarFormat.format(price);

export const percent = (from: number, to: number) => {
  const change = Number(((to / from - 1) * 100).toFixed(2));
  return { change, text: `${change > 0 ? "+" : ""}${change.toFixed(2)}%` };
};
