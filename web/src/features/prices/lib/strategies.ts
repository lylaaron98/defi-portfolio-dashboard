import { type Candle, DAY, HOUR, lengthOf, newYorkClock, type Size, SIZES } from "./candles";
import { type Prices, study, type StudyName, type Values } from "./studies";

/*
 * Well-known textbook rules, marked on the chart to look at. They aren't the owner's own rules, nothing
 * here trades, and there's no profit figure: only the simulator, with its fees and its checks, gives one.
 */
export interface Signal {
  /** The candle whose close met the rule. */
  index: number;
  side: "buy" | "sell";
}

export interface Strategy {
  label: string;
  about: string;
  buy: string;
  sell: string;
  studies: StudyName[];
  /** The longest candles it works on, in minutes. Null for any. */
  longest: number | null;
  signals: (prices: Prices, line: (id: string) => Values) => Signal[];
}

/** Where `one` goes from below `other` to above it, or back. `fresh` starts again at a candle. */
export function crossings(one: Values, other: Values, fresh?: (index: number) => boolean) {
  let side = 0;
  const found: Signal[] = [];
  one.forEach((value, index) => {
    const against = other[index];
    if (value === null || against === null || fresh?.(index)) side = 0;
    if (value === null || against === null) return;
    // While they're equal, it's still on the side it came from
    const now = Math.sign(value - against) || side;
    if (side && now !== side) found.push({ index, side: now > 0 ? "buy" : "sell" });
    side = now;
  });
  return found;
}

const closes = ({ candles }: Prices): Values => candles.map(({ close }) => close);
const flat = ({ candles }: Prices, level: number): Values => candles.map(() => level);
const only = (side: Signal["side"], found: Signal[]) => found.filter((each) => each.side === side);
const inOrder = (...found: Signal[][]) => found.flat().sort((one, next) => one.index - next.index);
const newDay = (candles: Candle[]) => (index: number) =>
  !index || dayOf(candles[index]) !== dayOf(candles[index - 1]);
const dayOf = ({ time }: Candle) => Math.floor(time / DAY);

const WITHIN_DAY = 240;

export const STRATEGIES = {
  averages: {
    label: "Average crossover",
    about: "Follows a trend by comparing a fast average with a slower one.",
    buy: "EMA 9 rises above EMA 21",
    sell: "EMA 9 falls below EMA 21",
    studies: ["ema9", "ema21"],
    longest: null,
    signals: (_, line) => crossings(line("ema9"), line("ema21")),
  },
  golden: {
    label: "Golden cross",
    about: "The slow version, for long trends. It’s usually read on daily candles.",
    buy: "SMA 50 rises above SMA 200",
    sell: "SMA 50 falls below SMA 200",
    studies: ["sma50", "sma200"],
    longest: null,
    signals: (_, line) => crossings(line("sma50"), line("sma200")),
  },
  rsi: {
    label: "RSI reversal",
    about: "Looks for a turn after prices have fallen or risen a lot.",
    buy: "RSI comes back above 30",
    sell: "RSI comes back below 70",
    studies: ["rsi"],
    longest: null,
    signals: (prices, line) =>
      inOrder(
        only("buy", crossings(line("rsi"), flat(prices, 30))),
        only("sell", crossings(line("rsi"), flat(prices, 70))),
      ),
  },
  macd: {
    label: "MACD crossover",
    about: "Looks for a trend that’s starting to speed up or slow down.",
    buy: "MACD rises above its signal line",
    sell: "MACD falls below its signal line",
    studies: ["macd"],
    longest: null,
    signals: (_, line) => crossings(line("macd"), line("macd-signal")),
  },
  bollinger: {
    label: "Bollinger bounce",
    about: "Expects prices to return after straying unusually far from their average.",
    buy: "the close comes back above the lower band",
    sell: "the close comes back below the upper band",
    studies: ["bollinger"],
    longest: null,
    signals: (prices, line) =>
      inOrder(
        only("buy", crossings(closes(prices), line("lower"))),
        only("sell", crossings(closes(prices), line("upper"))),
      ),
  },
  channel: {
    label: "Channel breakout",
    about: "Follows new highs, like the Turtle traders’ rule from the 1980s.",
    buy: "the close is above the highest high of the 20 candles before",
    sell: "after a buy, the close is below the lowest low of the 10 before",
    studies: ["channel"],
    longest: null,
    signals: ({ candles }, line) => {
      const [highest, lowest] = [line("highest"), line("lowest")];
      const found: Signal[] = [];
      let bought = false;
      candles.forEach(({ close }, index) => {
        const [high, low] = [highest[index], lowest[index]];
        if (high === null || low === null) return;
        if (bought ? close >= low : close <= high) return;
        found.push({ index, side: bought ? "sell" : "buy" });
        bought = !bought;
      });
      return found;
    },
  },
  vwap: {
    label: "VWAP cross",
    about: "Compares the price with what buyers have paid on average today.",
    buy: "the close rises above VWAP",
    sell: "the close falls below VWAP",
    studies: ["vwap"],
    longest: WITHIN_DAY,
    signals: (prices, line) => crossings(closes(prices), line("vwap"), newDay(prices.candles)),
  },
  opening: {
    label: "Opening range breakout",
    about: "Follows the first move out of the day’s first 30 minutes.",
    buy: "a candle first closes above the opening range that day",
    sell: "one first closes below it",
    studies: ["opening"],
    longest: 30,
    signals: ({ candles }, line) => {
      const [high, low] = [line("opening-high"), line("opening-low")];
      const fresh = newDay(candles);
      let left = new Set<Signal["side"]>();
      return candles.flatMap(({ close }, index): Signal[] => {
        if (fresh(index)) left = new Set(["buy", "sell"]);
        const [above, below] = [high[index], low[index]];
        if (above === null || below === null) return [];
        const side = close > above ? "buy" : close < below ? "sell" : null;
        return side && left.delete(side) ? [{ index, side }] : [];
      });
    },
  },
} as const satisfies Record<string, Strategy>;

export type StrategyName = keyof typeof STRATEGIES;
export const STRATEGY_NAMES = Object.keys(STRATEGIES) as StrategyName[];
export const strategy = (name: StrategyName): Strategy => STRATEGIES[name];

/** False when the candles are too long for a rule that works within a day. */
export function worksOn({ longest }: Pick<Strategy, "longest">, size: Size) {
  const { minutes } = SIZES[size];
  return longest === null || (minutes !== null && minutes <= longest);
}

/**
 * True once a candle is over and its last minute has had time to arrive. `readAt` is when the prices
 * were read, in seconds since 1970.
 */
export function finished({ time }: Candle, size: Size, readAt: number) {
  const { minutes } = SIZES[size];
  // A day's candle ends at 16:00, and a week's on Friday
  const ends =
    minutes !== null ? time + lengthOf(size) : time + (size === "1w" ? 4 * DAY : 0) + 16 * HOUR;
  return ends + 60 <= newYorkClock(readAt);
}

/** Where a strategy's rule was met. A candle that's still growing could change, so it never counts. */
export function signalsOf(name: StrategyName, prices: Prices, readAt: number): Signal[] {
  const { signals, studies, ...rest } = strategy(name);
  if (!worksOn(rest, prices.size)) return [];
  const lines = studies.flatMap((each) => study(each).lines(prices));
  const values = (id: string) => lines.find((line) => line.id === id)!.values;
  return signals(prices, values).filter(({ index }) =>
    finished(prices.candles[index], prices.size, readAt),
  );
}
