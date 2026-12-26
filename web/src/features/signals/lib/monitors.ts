/*
 * What someone can ask to be told about. The browser and the server both read a monitor with this, so
 * neither accepts one the other wouldn't. A monitor holds a limit, never a price that was read.
 */
import { SIZES } from "@/features/prices/lib/candles";
import { dollars, symbolSchema } from "@/features/prices/lib/chart-data";
import { strategy, STRATEGY_NAMES, type StrategyName } from "@/features/prices/lib/strategies";
import { z } from "zod";

export const MOST_MONITORS = 50;
/** Longer ones would only alert days apart, and shorter ones could end between two readings. */
export const CANDLES = ["5m", "15m", "30m", "1h"] as const;
export const PERCENTS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5] as const;
export const WINDOWS = { 15: "15 minutes", 30: "30 minutes", 60: "1 hour" } as const;
export const LEVELS = {
  vwap: "VWAP",
  "previous-high": "the previous day’s high",
  "previous-low": "the previous day’s low",
  "opening-high": "the opening range high",
  "opening-low": "the opening range low",
} as const;
export type LevelName = keyof typeof LEVELS;
export const LEVEL_NAMES = Object.keys(LEVELS) as LevelName[];
export const MOVES = { falls: "falls", rises: "rises", either: "moves" } as const;

const sideways = z.enum(["above", "below"]);
export const ruleSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("price"),
    way: sideways,
    price: z
      .number()
      .positive()
      .max(1_000_000)
      .transform((price) => Math.round(price * 10_000) / 10_000)
      .pipe(z.number().positive()),
  }),
  z.object({
    kind: z.literal("move"),
    way: z.enum(["falls", "rises", "either"]),
    percent: z.union(PERCENTS.map((each) => z.literal(each))),
    minutes: z.union([z.literal(15), z.literal(30), z.literal(60)]),
  }),
  z.object({
    kind: z.literal("level"),
    way: sideways,
    level: z.enum(LEVEL_NAMES as [LevelName, ...LevelName[]]),
  }),
  z
    .object({
      kind: z.literal("strategy"),
      strategy: z.enum(STRATEGY_NAMES as [StrategyName, ...StrategyName[]]),
      side: z.enum(["buy", "sell"]),
      size: z.enum(CANDLES),
    })
    .refine(({ strategy: name, size }) => fits(name, size), "Those candles are too long for it."),
]);
export type Rule = z.infer<typeof ruleSchema>;
export type Kind = Rule["kind"];

/** Some strategies only mean something on short candles. */
export function fits(name: StrategyName, size: (typeof CANDLES)[number]) {
  const { longest } = strategy(name);
  return longest === null || SIZES[size].minutes <= longest;
}

export const monitorSchema = z.object({
  id: z.uuid(),
  symbol: symbolSchema,
  rule: ruleSchema,
  /** Says so when the price gets near. Only for a price or a level. */
  warn: z.boolean(),
  /** Alerts at most once an hour. */
  hourly: z.boolean(),
  on: z.boolean(),
  /** In milliseconds since 1970. It's still checked while muted, but nothing is said. */
  mutedUntil: z.number().int().positive().nullable(),
});
export type Monitor = z.infer<typeof monitorSchema>;

/** Muted until it's turned back on. */
export const FOR_NOW = 8_640_000_000_000_000;

export const isMuted = ({ mutedUntil }: Pick<Monitor, "mutedUntil">, now: number) =>
  mutedUntil !== null && mutedUntil > now;

/** What it watches for, as a sentence. */
export function sentence({ symbol, rule }: Pick<Monitor, "symbol" | "rule">): string {
  switch (rule.kind) {
    case "price":
      return `${symbol} ${rule.way === "above" ? "rises above" : "falls below"} ${dollars(rule.price)}`;
    case "move":
      return `${symbol} ${MOVES[rule.way]} ${rule.percent}%${rule.way === "either" ? " either way" : ""} within ${WINDOWS[rule.minutes]}`;
    case "level":
      return `${symbol} crosses ${rule.way} ${LEVELS[rule.level]}`;
    case "strategy":
      return `${symbol} gives a ${rule.side} signal, ${labelOf(rule.strategy)}`;
  }
}

/** Keeps names such as RSI, EMA and VWAP in capitals. */
export function labelOf(name: StrategyName) {
  const { label } = strategy(name);
  return /^[A-Z]{2}/.test(label) ? label : label[0].toLowerCase() + label.slice(1);
}

export function kindOf(rule: Rule): string {
  if (rule.kind === "strategy") return `Strategy, ${SIZES[rule.size].minutes}-minute candles`;
  return { price: "Price", move: "Move", level: "Level" }[rule.kind];
}
