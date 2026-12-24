import type { Minute } from "./types";

/** How long the opening range lasts. Its high and low aren't known until it ends. */
export const OPENING_MINUTES = 30;

/** The average price so far, weighted by volume. Each value uses only that minute and earlier ones. */
export function vwap(minutes: Minute[]): number[] {
  let paid = 0;
  let volume = 0;
  return minutes.map((minute) => {
    paid += ((minute.high + minute.low + minute.close) / 3) * minute.volume;
    volume += minute.volume;
    return volume ? paid / volume : minute.close;
  });
}

/** The first half hour's high and low, or null while it's still going. */
export function openingRange(seen: Minute[]) {
  if (seen.length < OPENING_MINUTES) return null;
  const opening = seen.slice(0, OPENING_MINUTES);
  return {
    high: Math.max(...opening.map(({ high }) => high)),
    low: Math.min(...opening.map(({ low }) => low)),
  };
}

/** How much traded at each price so far, in even steps from the lowest price to the highest. */
export function volumeByPrice(seen: Minute[], steps = 16) {
  const low = Math.min(...seen.map((minute) => minute.low));
  const high = Math.max(...seen.map((minute) => minute.high));
  const size = Math.max(high - low, 0.01) / steps;
  const volumes = Array.from({ length: steps }, () => 0);
  for (const { close, volume } of seen) {
    volumes[Math.min(Math.floor((close - low) / size), steps - 1)] += volume;
  }
  return volumes.map((volume, index) => ({
    from: low + index * size,
    to: low + (index + 1) * size,
    volume,
  }));
}

/** The New York time at the end of a minute, such as 09:31 for the first. */
export function minuteEnd(index: number) {
  const total = 9 * 60 + 31 + index;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
