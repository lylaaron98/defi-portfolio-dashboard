import { type PriceSymbol, type Quote, SYMBOLS } from "@/features/prices/lib/chart-data";
import type { Holding } from "./holdings";

export interface SharePrice {
  now: number;
  /** When that price was, in seconds since 1970. */
  at: number;
  /** The 4 pm price of the day before. */
  before: number | null;
}

/** Genuine prices of the shares the demo starts with. */
export interface SharePrices {
  source: string;
  prices: Record<PriceSymbol, SharePrice>;
  /** True when newer prices can be followed while the page is open. */
  live?: boolean;
}

/** With the newest live prices in place of the ones the page came with. */
export function withLive(found: SharePrices, latest: Partial<Record<string, { quote: Quote }>>) {
  const prices = { ...found.prices };
  for (const symbol of SYMBOLS) {
    const { last, lastAt, before = null } = latest[symbol]?.quote ?? {};
    if (last && lastAt && lastAt >= prices[symbol].at)
      prices[symbol] = { now: last, at: lastAt, before };
  }
  return { ...found, prices };
}

/** Puts shares at their genuine price. Everything else keeps the one it has. */
export function atGenuine(holdings: Holding[], found: SharePrices | null): Holding[] {
  if (!found) return holdings;
  const prices = new Map(Object.entries(found.prices));
  return holdings.map((holding) => {
    const price = prices.get(holding.name.trim().toUpperCase());
    if (!price || holding.place !== "Shares and options") return holding;
    const { now, before } = price;
    return {
      ...holding,
      price: now,
      currency: "USD",
      asOf: new Date(price.at * 1000).toISOString().slice(0, 10),
      change: before ? (now / before - 1) * 100 : null,
    };
  });
}
