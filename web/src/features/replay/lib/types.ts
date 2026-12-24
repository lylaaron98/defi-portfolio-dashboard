import type { PriceSymbol } from "@/features/prices/lib/chart-data";

export interface Minute {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Session {
  symbol: PriceSymbol;
  day: string;
  /** Days that can be replayed, newest first. */
  days: string[];
  /** From 09:30 to 16:00. */
  minutes: Minute[];
  before: { high: number; low: number; close: number };
  /** What test runs did that day. Times are minutes after 09:30. */
  trades: { rule: string; boughtAt: number; soldAt: number }[];
}
