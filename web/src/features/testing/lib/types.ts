import type { PriceSymbol } from "@/features/prices/lib/chart-data";
import type { Trust } from "./trust";

/** The assumed distance between the price to buy and the price to sell. Every option test uses both. */
export type Gap = "narrow" | "wide";

export interface Trade {
  id: string;
  day: string;
  /** Minutes after 09:30 when it was bought and sold, or null when that isn't known. */
  boughtAt: number | null;
  soldAt: number | null;
  /** What was traded, such as "QQQ" or "QQQ 110 call". */
  name: string;
  bought: number;
  sold: number;
  /** Shares, or the shares that the option contracts stand for. */
  shares: number;
  gapCost: Record<Gap, number>;
  fees: number;
}

interface Run {
  id: string;
  rule: string;
  trades: Trade[];
}

/** One that the simulator made. */
export interface RuleTest extends Run {
  trades: (Trade & { boughtAt: number; soldAt: number })[];
  own?: undefined;
  version: number;
  symbol: PriceSymbol;
  kind: "shares" | "options";
  prices: string;
  simulator: string;
  from: string;
  to: string;
  /** The most recent dates, kept apart for a last check. */
  finalCheck: { from: string; to: string; uses: number };
  trust: Trust;
}

/** One that the owner added. */
export interface OwnRun extends Run {
  own: {
    market: string;
    start: number | null;
    about: string;
    /** False when only its trades were added. */
    details: boolean;
  };
}

export type TestRun = RuleTest | OwnRun;
