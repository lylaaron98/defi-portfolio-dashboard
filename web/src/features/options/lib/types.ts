import type { PriceSymbol } from "@/features/prices/lib/chart-data";
import type { OptionKind } from "./pricing";

export interface Contract {
  id: string;
  kind: OptionKind;
  strike: number;
  bid: number;
  ask: number;
  volatility: number;
  /** Contracts traded that day. */
  volume: number;
  /** Contracts still open. */
  open: number;
}

export interface Expiry {
  date: string;
  days: number;
  contracts: Contract[];
}

export interface OptionChain {
  symbol: PriceSymbol;
  share: number;
  /** The date the prices are from. */
  day: string;
  rate: number;
  expiries: Expiry[];
}
