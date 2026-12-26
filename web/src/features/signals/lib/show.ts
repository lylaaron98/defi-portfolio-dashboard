/* How the page words what a monitor found. */
import { SIZES } from "@/features/prices/lib/candles";
import { day, dollars, newYorkDate, time } from "@/features/prices/lib/chart-data";
import { percent, signedPercent } from "@/lib/format";
import type { Row } from "./board";
import { labelOf, LEVELS, type Monitor, type Rule, WINDOWS } from "./monitors";
import type { State } from "./watch";

export const NAMES: Record<State["show"] | "back", string> = {
  ok: "OK",
  warning: "Warning",
  alert: "Alert",
  past: "Already past",
  off: "Off",
  muted: "Muted",
  blocked: "Can’t check",
  waiting: "Waiting",
  back: "OK",
};

/** Just the time today, and the date too for any other day. All in New York. */
export const when = (at: number, now: number) =>
  newYorkDate(at) === newYorkDate(now) ? `Today, ${time(at)}` : `${day(at)}, ${time(at)}`;

export const chartLink = ({ symbol }: Pick<Monitor, "symbol">) =>
  `/dashboard/markets?share=${symbol}`;

/** The price where the limit is now, for the line on a small chart. */
export function limitPrice({ monitor: { rule }, state: { reading }, points }: Row): number | null {
  if (!reading) return null;
  if (rule.kind !== "move") return reading.limit;
  const last = points[points.length - 1]?.price;
  if (!last || reading.moved === undefined) return null;
  const start = last / (1 + reading.moved / 100);
  return start * (1 + ((reading.moved < 0 ? -1 : 1) * rule.percent) / 100);
}

/** The main figure of a monitor now, and what it means. */
export function figures({ monitor: { rule }, state: { reading }, alertedAt, points }: Row) {
  if (rule.kind === "strategy") {
    return {
      main: rule.side === "buy" ? "Buy signal" : "Sell signal",
      about: `${labelOf(rule.strategy)}, when the ${SIZES[rule.size].minutes}-minute candle ended at ${alertedAt ? time(alertedAt) : "–"}. It’s a textbook rule, not advice.`,
    };
  }
  if (!reading) return null;
  if (rule.kind === "move") {
    const moved = reading.moved ?? 0;
    return {
      main: signedPercent(moved),
      about: `from its ${moved < 0 ? "highest" : "lowest"} in the last ${WINDOWS[rule.minutes]}. Your limit is ${rule.percent}%.`,
    };
  }
  const last = points[points.length - 1]?.price;
  const beyond = (rule.way === "above") === reading.over > 0 ? "above" : "below";
  const what = rule.kind === "price" ? "your limit" : LEVELS[rule.level];
  return {
    main: last ? dollars(last) : "–",
    about: `${percent(Math.abs(reading.over))} ${beyond} ${what}${rule.kind === "level" ? `, ${dollars(reading.limit)}` : ""}`,
  };
}

/** When it's ready to alert again. */
export function readyAgain(rule: Rule) {
  if (rule.kind === "strategy") return "It alerts once for each new signal, after the candle ends.";
  const back =
    rule.kind === "move"
      ? `the move is less than ${rule.percent / 2}%`
      : "the price has gone back by 0.1%";
  return `It alerts once, then gets ready again after ${back}.`;
}

export const WHY = {
  alert: { price: "Reached its limit", move: "Reached its limit", level: "Crossed the level" },
  warning: "Within 0.5% of its limit",
  ok: "Back from its limit, so it’s ready again",
  blocked: "Prices stopped arriving",
  back: "Prices are arriving again",
} as const;
