import {
  type Candle,
  DAY,
  HOUR,
  MINUTES,
  newYorkClock,
  OPENS,
  type Size,
  SIZES,
  startOf,
} from "./candles";
import type { Bar } from "./chart-data";

/*
 * Calculations drawn on a price chart. Each value uses its own candle and those before it, never a later
 * one, and is null until there's enough to work it out. VWAP and the price levels follow
 * `engine/src/trade_engine/levels.py`.
 */
export type Values = (number | null)[];
export type LineColor = "blue" | "amber" | "violet" | "muted";

export interface StudyLine {
  id: string;
  name: string;
  values: Values;
  color: LineColor;
  dashed?: boolean;
  /** Flat until it changes. */
  steps?: boolean;
  /** Starts again each day, so nothing joins one day to the next. */
  daily?: boolean;
  /** Bars up and down from zero in place of a line. */
  bars?: boolean;
}

/** What the calculations start from. `bars` are what the candles were joined from. */
export interface Prices {
  bars: Bar[];
  candles: Candle[];
  size: Size;
  /** One for each candle. */
  sessions: Session[];
}

/** What was known of the main session when a candle ended. All null outside it. */
export interface Session {
  vwap: number | null;
  /** The session before. */
  previous: { high: number; low: number; close: number } | null;
  /** The high and low of the first 30 minutes, once they're over. */
  opening: { high: number; low: number } | null;
}

export const pricesOf = (bars: Bar[], candles: Candle[], size: Size): Prices => ({
  bars,
  candles,
  size,
  sessions: sessionsOf(bars, size),
});

/** The average of the last `count` values. */
export function average(values: Values, count: number): Values {
  let sum = 0;
  let known = 0;
  return values.map((value, index) => {
    if (value === null) {
      sum = 0;
      known = 0;
      return null;
    }
    sum += value;
    known += 1;
    if (known > count) {
      sum -= values[index - count]!;
      known = count;
    }
    return known === count ? sum / count : null;
  });
}

/** An average that counts later values more. It starts from the plain average of the first `count`. */
export function weighted(values: Values, count: number, part = 2 / (count + 1)): Values {
  const plain = average(values, count);
  let last: number | null = null;
  return values.map((value, index) => {
    if (value === null) last = null;
    else last = last === null ? plain[index] : last + (value - last) * part;
    return last;
  });
}

const both = (one: Values, other: Values, join: (one: number, other: number) => number): Values =>
  one.map((value, index) => {
    const second = other[index];
    return value === null || second === null ? null : join(value, second);
  });

const closes = (candles: Candle[]): Values => candles.map(({ close }) => close);

/** Two standard deviations either side of the average of the last 20. */
export function bands(candles: Candle[], count = 20, wide = 2) {
  const middle = average(closes(candles), count);
  const spread = middle.map((mean, index) => {
    if (mean === null) return null;
    let sum = 0;
    for (let at = index - count + 1; at <= index; at++) sum += (candles[at].close - mean) ** 2;
    return wide * Math.sqrt(sum / count);
  });
  return {
    middle,
    upper: both(middle, spread, (mean, each) => mean + each),
    lower: both(middle, spread, (mean, each) => mean - each),
  };
}

/** How much of the recent movement was up, from 0 to 100, with Wilder's own averaging. */
export function strength(candles: Candle[], count = 14): Values {
  const moves = candles.map(({ close }, index) =>
    index ? close - candles[index - 1].close : null,
  );
  const up = moves.map((move) => (move === null ? null : Math.max(move, 0)));
  const down = moves.map((move) => (move === null ? null : Math.max(-move, 0)));
  return both(weighted(up, count, 1 / count), weighted(down, count, 1 / count), (rise, fall) =>
    // A price that hasn't moved is neither strong nor weak
    rise + fall ? (100 * rise) / (rise + fall) : 50,
  );
}

/** The 12 average less the 26 one, and the 9 average of that. */
export function convergence(candles: Candle[]) {
  const all = closes(candles);
  const line = both(weighted(all, 12), weighted(all, 26), (fast, slow) => fast - slow);
  const signal = weighted(line, 9);
  return { line, signal, gap: both(line, signal, (one, other) => one - other) };
}

/** The highest high or lowest low of the `count` candles before each one. */
export function extreme(candles: Candle[], count: number, part: "high" | "low"): Values {
  const pick = part === "high" ? Math.max : Math.min;
  return candles.map((_, index) => {
    if (index < count) return null;
    let found = candles[index - count][part];
    for (let at = index - count + 1; at < index; at++) found = pick(found, candles[at][part]);
    return found;
  });
}

export const CLOSES = 16 * HOUR;
const RANGE_ENDS = 10 * HOUR;
/** From a Friday to the Tuesday after a holiday. A session further back never stands in. */
const LONGEST_BREAK = 4;

/** Follows each session, bar by bar. The bars are finer than the candles, so VWAP is closer. */
function sessionsOf(bars: Bar[], size: Size): Session[] {
  const length = MINUTES[SIZES[size].base];
  const found: Session[] = [];
  let candle = NaN;
  let today = NaN;
  let day: {
    whole: boolean;
    high: number;
    low: number;
    close: number;
    opening: Session["opening"];
    paid: number;
    volume: number | null;
  } | null = null;
  let previous: Session["previous"] = null;

  bars.forEach(([at, , high, low, close, volume = null], index) => {
    const start = startOf(at, size);
    if (start !== candle) {
      candle = start;
      found.push({ vwap: null, previous: null, opening: null });
    }
    if (length === null) return;
    const clock = newYorkClock(at);
    const date = Math.floor(clock / DAY);
    const time = clock % DAY;
    if (time < OPENS || time >= CLOSES) return;
    if (date !== today) {
      previous = day?.whole && date - today <= LONGEST_BREAK ? day : null;
      today = date;
      // The oldest bars can start part of the way through a day, and then its levels aren't known
      const whole = time === OPENS || index > 0;
      day = { whole, high, low, close, opening: null, paid: 0, volume: 0 };
    }
    if (!day) return;
    day.high = Math.max(day.high, high);
    day.low = Math.min(day.low, low);
    day.close = close;
    if (time < RANGE_ENDS) day.opening = { high: day.high, low: day.low };
    if (volume === null || day.volume === null) day.volume = null;
    else {
      day.volume += volume;
      day.paid += ((high + low + close) / 3) * volume;
    }
    found[found.length - 1] = {
      vwap: day.whole && day.volume ? day.paid / day.volume : null,
      previous,
      opening: day.whole && time + length * 60 >= RANGE_ENDS ? day.opening : null,
    };
  });
  return found;
}

export interface Study {
  label: string;
  /** What it says, in a few words. */
  about: string;
  /** Its own chart under the prices. */
  under?: { marks: number[]; range?: [number, number] };
  /** Starts again each day, so it means nothing on candles of a day or longer. */
  withinDay?: boolean;
  /** How many candles it takes before the first value. */
  needs: number;
  lines: (prices: Prices) => StudyLine[];
}

const plain = (count: number, color: LineColor): Study => ({
  label: `SMA ${count}`,
  about: `Average close of the last ${count} candles`,
  needs: count,
  lines: ({ candles }) => [
    { id: `sma${count}`, name: `SMA ${count}`, color, values: average(closes(candles), count) },
  ],
});
const quick = (count: number, color: LineColor): Study => ({
  label: `EMA ${count}`,
  about: `Average of the last ${count} that counts newer candles more`,
  needs: count * 3,
  lines: ({ candles }) => [
    {
      id: `ema${count}`,
      name: `EMA ${count}`,
      color,
      dashed: true,
      values: weighted(closes(candles), count),
    },
  ],
});

export const STUDIES = {
  sma20: plain(20, "blue"),
  sma50: plain(50, "amber"),
  sma200: plain(200, "violet"),
  ema9: quick(9, "blue"),
  ema21: quick(21, "amber"),
  vwap: {
    label: "VWAP",
    about: "Average price paid since 09:30, by how much traded",
    withinDay: true,
    needs: 1,
    lines: ({ sessions }) => [
      {
        id: "vwap",
        name: "VWAP",
        color: "violet",
        daily: true,
        values: sessions.map(({ vwap }) => vwap),
      },
    ],
  },
  bollinger: {
    label: "Bollinger Bands",
    about: "How far prices usually stray from their average of 20",
    needs: 20,
    lines: ({ candles }) => {
      const { upper, middle, lower } = bands(candles);
      const look = { color: "violet", dashed: true } as const;
      return [
        { id: "upper", name: "Upper band", ...look, values: upper },
        { id: "middle", name: "Middle band", color: "muted", values: middle },
        { id: "lower", name: "Lower band", ...look, values: lower },
      ];
    },
  },
  channel: {
    label: "Price channel",
    about: "Highest high of 20 candles, and lowest low of 10",
    needs: 21,
    lines: ({ candles }) => [
      {
        id: "highest",
        name: "High of the last 20",
        color: "blue",
        steps: true,
        values: extreme(candles, 20, "high"),
      },
      {
        id: "lowest",
        name: "Low of the last 10",
        color: "amber",
        steps: true,
        values: extreme(candles, 10, "low"),
      },
    ],
  },
  previous: {
    label: "Previous day",
    about: "High, low and close of the session before",
    withinDay: true,
    needs: 1,
    lines: ({ sessions }) =>
      (["high", "low", "close"] as const).map((part) => ({
        id: `previous-${part}`,
        name: `Previous ${part}`,
        color: "muted",
        dashed: part !== "close",
        daily: true,
        values: sessions.map(({ previous }) => previous?.[part] ?? null),
      })),
  },
  opening: {
    label: "Opening range",
    about: "High and low of the first 30 minutes",
    withinDay: true,
    needs: 1,
    lines: ({ sessions }) =>
      (["high", "low"] as const).map((part) => ({
        id: `opening-${part}`,
        name: `Opening ${part}`,
        color: part === "high" ? "blue" : "amber",
        daily: true,
        values: sessions.map(({ opening }) => opening?.[part] ?? null),
      })),
  },
  volume: {
    label: "Volume",
    about: "How much traded in each candle",
    needs: 1,
    // Drawn along the bottom of the prices
    lines: ({ candles }) => [
      {
        id: "volume",
        name: "Volume",
        color: "muted",
        bars: true,
        values: candles.map(({ volume }) => volume),
      },
    ],
  },
  rsi: {
    label: "RSI",
    about: "How strongly it’s been rising. Over 70 is high, under 30 is low",
    under: { marks: [30, 70], range: [0, 100] },
    needs: 14 * 4,
    lines: ({ candles }) => [
      { id: "rsi", name: "RSI 14", color: "violet", values: strength(candles) },
    ],
  },
  macd: {
    label: "MACD",
    about: "Whether a rise or fall is speeding up",
    under: { marks: [0] },
    needs: 26 * 3,
    lines: ({ candles }) => {
      const { line, signal, gap } = convergence(candles);
      return [
        { id: "macd-gap", name: "Gap", color: "muted", bars: true, values: gap },
        { id: "macd", name: "MACD", color: "blue", values: line },
        { id: "macd-signal", name: "Signal line", color: "amber", values: signal },
      ];
    },
  },
} as const satisfies Record<string, Study>;

export type StudyName = keyof typeof STUDIES;
export const STUDY_NAMES = Object.keys(STUDIES) as StudyName[];
export const study = (name: StudyName): Study => STUDIES[name];
