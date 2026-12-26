/* How each monitor stands against the live prices. It only decides: asking and saving are elsewhere. */
import { type Base, DAY, MINUTES, newYorkClock, SIZES } from "@/features/prices/lib/candles";
import type { Bar, Quote } from "@/features/prices/lib/chart-data";
import {
  basisOf,
  dayOf,
  FIVE,
  mayAlert,
  type Moment,
  next,
  type Phase,
  read,
  type Reading,
  type Said,
  sessionsIn,
  type Standing,
  strategySignals,
  toSay,
} from "./check";
import { isMuted, type Monitor } from "./monitors";

/** Past prices, and when they were read, in seconds since 1970. */
export interface History {
  bars: Bar[];
  readAt: number;
  problem?: string;
}

export interface Feed {
  /** In seconds since 1970. */
  now: number;
  /** Why no price is arriving at all. */
  problem?: string;
  quote: (symbol: string) => Quote | undefined;
  /** The last price of each minute seen so far, oldest first. */
  trail: (symbol: string) => Moment[];
  history: (symbol: string, base: Base) => History | undefined;
}

export interface State {
  show: Phase | "off" | "muted" | "blocked" | "waiting";
  why?: string;
  reading?: Reading;
}

export interface Judged {
  state: State;
  /** Only when it changed. */
  standing?: Standing;
  said: Said | null;
}

const QUIET = 5 * 60;
/** How long after a candle ends its prices should have been read. */
const LATE = 4 * 60;
const WAITING = "Waiting for the first prices.";
const NO_TRADES = "No trades in the last 5 minutes. The market may be closed.";

const still = (state: State): Judged => ({ state, said: null });

/** Works something out once for each set of prices, because they're looked at every few seconds. */
function once<T>(work: (bars: Bar[]) => T) {
  const done = new WeakMap<Bar[], T>();
  return (bars: Bar[]) => {
    if (!done.has(bars)) done.set(bars, work(bars));
    return done.get(bars)!;
  };
}
const sessionsOf = once(sessionsIn);
const signalsOf = once(() => new Map<string, ReturnType<typeof strategySignals>>());

/** Past prices, then the live ones that came after them. */
export function pointsOf(symbol: string, { quote, trail, history }: Feed): Moment[] {
  const past = (history(symbol, "5")?.bars ?? []).map(([at, , , , price]) => ({
    at: at + FIVE,
    price,
  }));
  const ended = past[past.length - 1]?.at ?? -Infinity;
  const now = quote(symbol);
  const live = trail(symbol).filter(({ at }) => at > ended);
  return now?.last && now.lastAt && now.lastAt >= ended
    ? [...past, ...live.filter(({ at }) => at < now.lastAt!), { at: now.lastAt, price: now.last }]
    : [...past, ...live];
}

/** The levels now, or null outside the main session and until its first candle has been read. */
function sessionNow({ bars }: History, at: number) {
  const last = bars[bars.length - 1];
  if (!last || dayOf(last[0]) !== dayOf(at) || at - last[0] > FIVE * 3) return null;
  const sessions = sessionsOf(bars);
  return sessions[sessions.length - 1];
}

export function judge(
  monitor: Monitor,
  before: Standing | null,
  alertedAt: number | null,
  feed: Feed,
): Judged {
  const { rule, symbol } = monitor;
  if (!monitor.on) return still({ show: "off" });
  const { now } = feed;
  const muted = isMuted(monitor, now * 1000);
  const found = decide();
  if (!found.standing) return muted ? { ...found, state: { show: "muted" }, said: null } : found;
  // A muted monitor is still followed, so it doesn't alert about the past once it's turned back on
  if (muted) return { standing: found.standing, state: { show: "muted" }, said: null };
  const silent = found.said === "alert" && !mayAlert(monitor, alertedAt, found.standing.at);
  return silent ? { ...found, said: null } : found;

  function decide(): Judged {
    if (feed.problem) return still({ show: "blocked", why: feed.problem });
    const base = basisOf(rule);
    const history = base ? feed.history(symbol, base) : undefined;
    if (history?.problem) return still({ show: "blocked", why: history.problem });
    const quote = feed.quote(symbol);
    if (!quote) return still({ show: "waiting", why: WAITING });
    if (!quote.last || !quote.lastAt) {
      return still({ show: "waiting", why: `No live price for ${symbol} right now.` });
    }
    const quiet = now - quote.lastAt > QUIET;
    const resting = (why: string) => still({ show: "waiting", why });
    if (base && !history) return resting(WAITING);
    if (base && history && !quiet && now - history.readAt > MINUTES[base]! * 60 + LATE) {
      return still({ show: "blocked", why: `${symbol}’s latest candles haven’t arrived.` });
    }
    if (rule.kind === "strategy") return byCandle(history!, quiet);
    if (quiet) return resting(NO_TRADES);

    const points =
      rule.kind === "move" ? pointsOf(symbol, feed) : [{ at: quote.lastAt, price: quote.last }];
    const session = history ? sessionNow(history, quote.lastAt) : null;
    const reading = read(rule, points, session);
    if (!reading) {
      return resting("This level isn’t known yet. It’s only worked out during the main session.");
    }
    const standing = next(monitor, before, reading);
    return {
      state: { show: standing.phase, reading },
      standing: standing === before ? undefined : standing,
      said: toSay(rule, before, standing),
    };
  }

  function byCandle({ bars, readAt }: History, quiet: boolean): Judged {
    if (rule.kind !== "strategy") throw new Error("Only a strategy goes by candles.");
    const known = signalsOf(bars);
    // The same bars can be read again once their last candle has had time to finish
    const key = JSON.stringify([rule, readAt]);
    if (!known.has(key)) known.set(key, strategySignals(rule, bars, readAt));
    const signals = known.get(key);
    if (!signals) {
      return still({ show: "blocked", why: "There aren’t enough past prices for this strategy." });
    }
    const length = SIZES[rule.size].minutes * 60;
    // New York's clock to the usual one, by how far apart they are now
    const apart = newYorkClock(readAt) - readAt;
    const ends = signals.found
      .filter((time) => signals.latest.includes(time))
      .map((time) => time - apart + length);
    const newest = ends[ends.length - 1];
    if (!before) {
      return { state: { show: "ok" }, standing: { phase: "ok", at: now }, said: null };
    }
    const fresh = newest !== undefined && newest > before.at;
    const standing: Standing = fresh ? { phase: "alert", at: newest } : before;
    // It lasts until the next candle ends, because a signal is about one candle
    const lasting = standing.phase === "alert" && now < standing.at + length + LATE;
    if (quiet && !lasting) return still({ show: "waiting", why: NO_TRADES });
    return {
      state: { show: lasting ? "alert" : "ok" },
      standing: fresh ? standing : undefined,
      said: fresh ? "alert" : null,
    };
  }
}

/** When to read candles again: a little after the next one ends, which is once for each candle. */
export function untilNextCandle(base: Base, nowMs: number) {
  const length = (MINUTES[base] ?? DAY / 60) * 60_000;
  return length - (nowMs % length) + 65_000;
}
