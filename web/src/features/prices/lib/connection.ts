/** What became of a sign-in to a price source, as the Settings page's address says it. */
export const OUTCOMES = {
  connected: "Connected. Markets and Options now show real prices, to you alone.",
  wide: "That approval allowed more than reading prices, so it wasn’t kept. Connect again and tick only the permission to read quotes.",
  refused: "Reading prices wasn’t approved, so nothing was connected.",
  failed: "That didn’t work, and nothing was connected. Try again, or use the other way below.",
} as const;
export type Outcome = keyof typeof OUTCOMES;

export const isOutcome = (value: unknown): value is Outcome =>
  typeof value === "string" && Object.hasOwn(OUTCOMES, value);

export interface Connection {
  source: string;
  /** When it was approved, in milliseconds since 1970, or null when it isn't. */
  since: number | null;
}

export const sourceName = (source: string) => source[0].toUpperCase() + source.slice(1);
