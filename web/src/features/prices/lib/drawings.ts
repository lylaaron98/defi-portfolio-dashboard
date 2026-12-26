"use client";

import { kept } from "@/lib/kept";
import { z } from "zod";
import { type Candle, DAY } from "./candles";

/** A place on the chart: a candle's time on New York's clock, and a price. */
const placeSchema = z.object({ time: z.number(), price: z.number() });
export type Place = z.infer<typeof placeSchema>;

export const TOOLS = {
  line: { label: "Line", places: 2, how: "Tap where it starts, then where it ends." },
  ray: { label: "Trend", places: 2, how: "Tap two points. It carries on to the right." },
  level: { label: "Price", places: 1, how: "Tap a price to draw a line across." },
  retrace: {
    label: "Fibonacci",
    places: 2,
    how: "Tap where a move starts, then where it ends.",
  },
} as const;
export type Tool = keyof typeof TOOLS;
export const TOOL_NAMES = Object.keys(TOOLS) as Tool[];

const drawingSchema = z.object({
  id: z.string(),
  tool: z.enum(TOOL_NAMES),
  places: z.array(placeSchema).min(1).max(2),
});
export type Drawing = z.infer<typeof drawingSchema>;

/** What's drawn on each share, kept in this browser and nowhere else. */
export const drawings = kept("chart-drawings", z.record(z.string(), z.array(drawingSchema)), {});

/** How far back a move often goes, as parts of it. */
export const RETRACES = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const retraced = ([from, to]: Place[], part: number) =>
  to.price + (from.price - to.price) * part;

/**
 * The candle a time falls in, so a drawing stays put when the candles get longer or shorter. Null when
 * it's from before the first one. A time between two candles goes to the later one.
 */
export function placeOf(time: number, candles: Candle[], length: number) {
  if (!candles.length) return null;
  // A day's own candle is timed at midnight, before that day's shorter ones start
  const first = candles[0].time;
  if (time < (time % DAY ? first : first - (first % DAY))) return null;
  let [low, high] = [0, candles.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (candles[middle].time + length > time) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** True when a line starts before the first candle, so it can't be drawn. One across still can. */
export const tooEarly = ({ tool, places }: Drawing, candles: Candle[], length: number) =>
  (tool === "line" || tool === "ray") &&
  places.some(({ time }) => placeOf(time, candles, length) === null);

export interface Spot {
  x: number;
  y: number;
}

/** How far a spot is from the line between two others. */
export function distance({ x, y }: Spot, from: Spot, to: Spot) {
  const [wide, tall] = [to.x - from.x, to.y - from.y];
  const size = wide ** 2 + tall ** 2;
  const along = size ? ((x - from.x) * wide + (y - from.y) * tall) / size : 0;
  const near = Math.min(Math.max(along, 0), 1);
  return Math.hypot(x - from.x - near * wide, y - from.y - near * tall);
}

/** A finger or a mouse rarely lands exactly on a high or a low, so a close one is taken. */
export function snapped(price: number, { open, high, low, close }: Candle, reach: number) {
  const nearest = [open, high, low, close].reduce((best, each) =>
    Math.abs(each - price) < Math.abs(best - price) ? each : best,
  );
  return Math.abs(nearest - price) <= reach ? nearest : Math.round(price * 100) / 100;
}
