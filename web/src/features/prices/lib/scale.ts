import type { Point } from "./chart-data";

export interface Scale {
  low: number;
  high: number;
  /** Prices to draw a line at. */
  ticks: number[];
}

/** A range of prices with a little room, and three to six round prices inside it. */
export function scaleFor(prices: number[]): Scale {
  const lowest = prices.reduce((a, b) => Math.min(a, b));
  const highest = prices.reduce((a, b) => Math.max(a, b));
  const room = Math.max((highest - lowest) * 0.08, 0.02);
  const low = lowest - room;
  const high = highest + room;
  const rough = (high - low) / 5;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((times) => times * size).find((each) => each >= rough)!;
  const ticks: number[] = [];
  for (let count = Math.ceil(low / step); count * step <= high; count += 1) {
    ticks.push(count * step);
  }
  return { low, high, ticks };
}

/** How far down a price sits, as a percentage. */
export const down = ({ low, high }: Scale, price: number) => ((high - price) / (high - low)) * 100;

/** How far across a point sits, as a percentage. Closed hours take no space. */
export const across = (index: number, count: number) => (index / Math.max(count - 1, 1)) * 100;

export function pathThrough(points: Point[], scale: Scale, first = 0, count = points.length) {
  return points
    .map(
      ({ price }, index) =>
        `${index ? "L" : "M"}${across(first + index, count).toFixed(3)} ${down(scale, price).toFixed(3)}`,
    )
    .join("");
}
