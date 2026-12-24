import type { PriceSymbol } from "@/features/prices/lib/chart-data";

/** The assumed distance between the price to buy and the price to sell. Every option test uses both. */
export type Gap = "narrow" | "wide";

export interface Trade {
  id: string;
  day: string;
  /** Minutes after 09:30 when it was bought and sold. */
  boughtAt: number;
  soldAt: number;
  /** What was traded, such as "QQQ" or "QQQ 110 call". */
  name: string;
  bought: number;
  sold: number;
  /** Shares, or the shares that the option contracts stand for. */
  shares: number;
  gapCost: Record<Gap, number>;
  fees: number;
}

export interface TestRun {
  id: string;
  rule: string;
  version: number;
  symbol: PriceSymbol;
  kind: "shares" | "options";
  prices: string;
  simulator: string;
  from: string;
  to: string;
  /** The most recent dates, kept apart for a last check. */
  finalCheck: { from: string; to: string; uses: number };
  trades: Trade[];
}
