import type { PriceSymbol } from "@/features/prices/lib/chart-data";
import type { Size } from "./futures";

/** What a broker holds for each contract. */
export interface Deposit {
  /** Needed to open one. */
  open: number;
  /** Below this, the broker asks for more money. */
  keep: number;
}

export interface FutureMonth {
  /** The last day it trades. */
  expires: string;
  days: number;
  /** Such as H26, which goes after the contract's symbol. */
  code: string;
  /** One price for each of the market's `dates`, in points. */
  prices: number[];
  /** Index points its companies are expected to pay out before it expires. */
  dividends: number;
  sizes: Record<Size, { volume: number; open: number }>;
}

export interface FuturesMarket {
  index: string;
  /** The ETF that follows the same index. */
  fund: PriceSymbol;
  symbols: Record<Size, string>;
  /** What one point is worth, in dollars. */
  perPoint: Record<Size, number>;
  deposits: Record<Size, Deposit>;
  /** Trading days, oldest first. */
  dates: string[];
  /** The index itself on each of those days. */
  levels: number[];
  rate: number;
  /** Soonest first. */
  months: FutureMonth[];
}
