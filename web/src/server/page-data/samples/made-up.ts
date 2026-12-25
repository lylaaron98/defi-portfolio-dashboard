// SYNTHETIC: what the samples share. The same seed always gives the same figures.
import { sampleSessions } from "@/features/prices/lib/sample-prices";

/** The date every sample is made for, which is also the last day of the sample charts. */
export const TODAY = "2026-01-07";

export function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** The last trading days, oldest first. */
export const tradingDays = (count: number) =>
  sampleSessions(count).map((opens) => new Date(opens * 1000).toISOString().slice(0, 10));

/** The last days of any kind, oldest first. */
export const lastDays = (count: number, today = TODAY) =>
  Array.from({ length: count }, (_, index) =>
    new Date(Date.parse(today) - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );

/** A wandering line that ends at exactly 1, for a history that has to end at a known figure. */
export function wander(count: number, size: number, rise: number, shift: number) {
  const height = (index: number) => {
    const back = index - (count - 1);
    return (
      back * (rise / count) +
      size *
        (Math.sin(back / 23 + shift) +
          0.5 * Math.sin(back / 6.1 + shift * 2) +
          0.25 * Math.sin(back / 2.3 + shift * 3) -
          (Math.sin(shift) + 0.5 * Math.sin(shift * 2) + 0.25 * Math.sin(shift * 3)))
    );
  };
  return Array.from({ length: count }, (_, index) => 1 + height(index));
}
