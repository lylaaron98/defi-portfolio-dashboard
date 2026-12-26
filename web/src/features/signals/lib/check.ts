/*
 * Decides when a monitor alerts. The live checks and the preview both go through `next`, so the
 * preview can't promise something the live one doesn't do. It only knows prices up to its own time.
 */
import {
  candles,
  DAY,
  type Base,
  newYorkClock,
  OPENS,
  type Size,
  SIZES,
} from "@/features/prices/lib/candles";
import type { Bar } from "@/features/prices/lib/chart-data";
import { finished, signalsOf, strategy } from "@/features/prices/lib/strategies";
import { CLOSES, pricesOf, type Session, STUDIES } from "@/features/prices/lib/studies";
import type { LevelName, Monitor, Rule } from "./monitors";

/** `past` was already over its limit when it was added, so it waits for the price to come back. */
export const PHASES = ["ok", "warning", "alert", "past"] as const;
export type Phase = (typeof PHASES)[number];
export interface Standing {
  phase: Phase;
  /** When it got there, in seconds since 1970. */
  at: number;
}

/** A price and when it was, in seconds since 1970. */
export interface Moment {
  at: number;
  price: number;
}

/** How far the price has to come back before it can alert again, and how near counts as close. */
export const BACK = 0.1;
export const NEAR = 0.5;
const HOUR = 3600;

export interface Reading {
  at: number;
  /** How far over its limit it is, in percent. Below zero it hasn't got there. */
  over: number;
  /** What it's compared with: the price of a limit or a level, or the percentage of a move. */
  limit: number;
  /** For a move, how far it has gone. */
  moved?: number;
}

const percentOver = (way: "above" | "below", price: number, limit: number) =>
  (way === "above" ? price / limit - 1 : 1 - price / limit) * 100;

/** The biggest fall from a high, or rise from a low, up to the last of these. */
export function moveOver(points: Moment[], way: "falls" | "rises" | "either"): number {
  const last = points[points.length - 1].price;
  const prices = points.map(({ price }) => price);
  const fell = (last / Math.max(...prices) - 1) * 100;
  const rose = (last / Math.min(...prices) - 1) * 100;
  if (way === "falls") return fell;
  if (way === "rises") return rose;
  return -fell > rose ? fell : rose;
}

export function levelOf(level: LevelName, { vwap, previous, opening }: Session): number | null {
  if (level === "vwap") return vwap;
  if (level === "previous-high") return previous?.high ?? null;
  if (level === "previous-low") return previous?.low ?? null;
  return (level === "opening-high" ? opening?.high : opening?.low) ?? null;
}

/**
 * How a rule stands at the last of `points`, which are oldest first. Null when there's nothing to
 * compare with, such as a level before it's known.
 */
export function read(
  rule: Exclude<Rule, { kind: "strategy" }>,
  points: Moment[],
  session: Session | null,
): Reading | null {
  const last = points[points.length - 1];
  if (!last) return null;
  const { at, price } = last;
  if (rule.kind === "move") {
    const inside = points.filter((point) => point.at > at - rule.minutes * 60);
    const moved = moveOver(inside, rule.way);
    const size = Math.abs(moved);
    return { at, over: size - rule.percent, limit: rule.percent, moved };
  }
  const limit = rule.kind === "price" ? rule.price : session && levelOf(rule.level, session);
  return limit === null ? null : { at, over: percentOver(rule.way, price, limit), limit };
}

export const dayOf = (at: number) => Math.floor(newYorkClock(at) / DAY);

/**
 * Where a rule starts from. Each day has its own levels, so yesterday's standing says nothing about
 * today's. VWAP starts at the first price itself, so a day's first reading is never a crossing.
 */
function startOf(rule: Rule, before: Standing | null, at: number): Phase | null {
  if (!before || rule.kind !== "level" || dayOf(before.at) === dayOf(at))
    return before?.phase ?? null;
  return rule.level === "vwap" ? null : "ok";
}

/** A price is always close to VWAP, so that would warn all day. */
export const canWarn = (rule: Rule) =>
  rule.kind === "price" || (rule.kind === "level" && rule.level !== "vwap");

/** Where a monitor goes from `before`. A monitor nobody has checked yet has no standing. */
export function next(
  { rule, warn }: Pick<Monitor, "rule" | "warn">,
  before: Standing | null,
  { at, over }: Reading,
): Standing {
  const from = startOf(rule, before, at);
  const reached = rule.kind === "move" ? over >= 0 : over > 0;
  const back = rule.kind === "move" ? -rule.percent / 2 : -BACK;
  const near = warn && canWarn(rule);
  const go = (): Phase => {
    if (reached) return from === null || from === "past" ? "past" : "alert";
    // Still too close to its limit to count as gone
    if ((from === "alert" || from === "past") && over >= back) return from;
    if (near && over >= -NEAR - (from === "warning" ? BACK : 0)) return "warning";
    return "ok";
  };
  const phase = go();
  // A new day is noted even when nothing else changed, so its next reading isn't taken for the first
  const sameDay = rule.kind !== "level" || (before !== null && dayOf(before.at) === dayOf(at));
  return before && phase === before.phase && sameDay ? before : { phase, at };
}

export type Said = "alert" | "warning" | "ok";

/** What to say about a change, or null when it's nothing to mention. */
export function toSay(rule: Rule, before: Standing | null, now: Standing): Said | null {
  if (now === before) return null;
  const from = startOf(rule, before, now.at);
  if (from === null) return null;
  if (now.phase === "alert") return from === "alert" ? null : "alert";
  if (from === "alert") return "ok";
  return now.phase === "warning" && from === "ok" ? "warning" : null;
}

/** False when an alert is left out because there was one less than an hour before. */
export const mayAlert = ({ hourly }: Pick<Monitor, "hourly">, last: number | null, at: number) =>
  !hourly || last === null || at - last >= HOUR;

/** The candles a rule is worked out from. A price on its own needs none. */
export function basisOf(rule: Rule): Base | null {
  if (rule.kind === "price") return null;
  return rule.kind === "strategy" ? SIZES[rule.size].base : "5";
}

/** Fewer candles than this and a strategy's lines aren't settled. */
const needsOf = (rule: Extract<Rule, { kind: "strategy" }>) =>
  Math.max(...strategy(rule.strategy).studies.map((name) => STUDIES[name].needs));

/** A strategy's signals on one side, as the start of each candle on New York's clock. */
export function strategySignals(
  rule: Extract<Rule, { kind: "strategy" }>,
  bars: Bar[],
  readAt: number,
) {
  const joined = candles(bars, rule.size);
  if (joined.length < needsOf(rule)) return null;
  const done = joined.filter((candle) => finished(candle, rule.size, readAt));
  const found = signalsOf(rule.strategy, pricesOf(bars, joined, rule.size), readAt)
    .filter(({ side }) => side === rule.side)
    .map(({ index }) => joined[index].time);
  return { found, latest: done.slice(-2).map(({ time }) => time) };
}

export const FIVE = 300;
const SIZE: Size = "5m";

/** The levels at the end of each 5-minute candle, one for each bar. */
export const sessionsIn = (bars: Bar[]) => pricesOf(bars, candles(bars, SIZE), SIZE).sessions;

export interface Change extends Moment {
  said: Said;
}

export interface Preview {
  /** Every change in the days shown, oldest first. */
  changes: Change[];
  alerts: Moment[];
  /** How many trading days they cover. */
  days: number;
  /** When the first of those days starts. */
  from: number;
  /** What the price is compared with at each bar, or null where that isn't known. */
  limits: (number | null)[];
  /** The bars those days have. */
  bars: Bar[];
  /** How it stood at the end. Null for a strategy, or with nothing to go on. */
  last: { standing: Standing; reading: Reading } | null;
}

/** What a monitor would have done over past prices, going through them one at a time. */
export function preview(
  monitor: Pick<Monitor, "rule" | "warn" | "hourly">,
  bars: Bar[],
  readAt: number,
  most = 5,
): Preview | null {
  const inSession = (at: number) => {
    const time = newYorkClock(at) % DAY;
    return time >= OPENS && time < CLOSES;
  };
  const days = [...new Set(bars.filter(([at]) => inSession(at)).map(([at]) => dayOf(at)))];
  // The first day there is only gives the levels for the next
  const shown = days.length > most ? days.slice(-most) : days.slice(1);
  if (!shown.length) return null;
  const first = bars.findIndex(([at]) => dayOf(at) >= shown[0]);
  const from = bars[first][0];
  const { rule } = monitor;
  const changes: Change[] = [];
  const limits: Preview["limits"] = bars.map(() => null);
  let last: Preview["last"] = null;

  if (rule.kind === "strategy") {
    const signals = strategySignals(rule, bars, readAt);
    if (!signals) return null;
    const times = new Set(signals.found);
    const joined = candles(bars, rule.size);
    const length = SIZES[rule.size].minutes * 60;
    for (const { time, close } of joined) {
      // Both are on New York's clock here, and a signal comes at its candle's end
      if (times.has(time)) {
        changes.push({ at: toMoment(time, bars) + length, price: close, said: "alert" });
      }
    }
  } else {
    const sessions = rule.kind === "level" ? sessionsIn(bars) : [];
    const points: Moment[] = [];
    let standing: Standing | null = null;
    bars.forEach(([start, , , , price], index) => {
      points.push({ at: start + FIVE, price });
      while (points[0].at <= start + FIVE - HOUR) points.shift();
      const reading = read(rule, points, sessions[index] ?? null);
      if (!reading) return;
      if (rule.kind !== "move") limits[index] = reading.limit;
      const now = next(monitor, standing, reading);
      const said = toSay(rule, standing, now);
      if (said) changes.push({ at: now.at, price, said });
      standing = now;
      last = { standing, reading };
    });
  }

  let alerted: number | null = null;
  const alerts: Moment[] = [];
  for (const { said, at, price } of changes) {
    if (said !== "alert" || !mayAlert(monitor, alerted, at)) continue;
    alerted = at;
    if (at > from) alerts.push({ at, price });
  }
  return {
    changes: changes.filter(({ at }) => at > from),
    alerts,
    days: shown.length,
    from,
    limits: limits.slice(first),
    bars: bars.slice(first),
    last,
  };
}

/** The moment a candle starts, from the first bar inside it. */
function toMoment(time: number, bars: Bar[]) {
  // New York is a fixed distance from UTC within a day, so any bar of that day gives it
  const near = bars.find(([at]) => dayOf(at) === Math.floor(time / DAY))!;
  return time - (newYorkClock(near[0]) - near[0]);
}
