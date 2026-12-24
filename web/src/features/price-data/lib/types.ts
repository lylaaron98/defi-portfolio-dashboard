/** What a day's prices look like: all there, missing for a known reason, or missing without one. */
export type DayState = "complete" | "explained" | "unexplained";

export interface Gap {
  id: string;
  name: string;
  day: string;
  /** New York time, or UTC for crypto. */
  from: string;
  to: string;
  minutes: number;
  /** Null when nothing explains it. Tests skip those days. */
  reason: string | null;
}

export interface Coverage {
  name: string;
  kind: string;
  hours: string;
  from: string;
  prices: number;
  days: { day: string; state: DayState }[];
}

export interface PriceDataReport {
  coverage: Coverage[];
  gaps: Gap[];
}
