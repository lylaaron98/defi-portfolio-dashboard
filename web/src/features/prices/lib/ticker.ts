"use client";

/* What the bar of moving prices at the top of every page shows. */
import type { LivePrices } from "../hooks/use-live-prices";
import { kept } from "@/lib/kept";
import { z } from "zod";
import { type ChartData, closeBefore, SYMBOLS } from "./chart-data";
import { COINS } from "./coins";
import type { Share } from "./shares";

/** Large US companies, so the bar has something to show before anyone picks a share. */
const WELL_KNOWN = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA"];
/** More than this takes minutes to pass by. */
const MOST = 40;

/** Whether the bar is stopped. It stays that way in this browser. */
export const stopped = kept<boolean>("price-bar-stopped", z.boolean(), false);

export interface Tick {
  symbol: string;
  price: number | null;
  /** The last 16:00 price from an earlier day. */
  before: number | null;
}

/** The two funds and the coins, then the person's own list, then well-known companies, each once. */
export const symbolsFor = (own: Share[]) =>
  [...new Set([...SYMBOLS, ...COINS, ...own.map(({ symbol }) => symbol), ...WELL_KNOWN])].slice(
    0,
    MOST,
  );

/** Prices from the visitor's own source. A share the source has no price for is left out. */
export function askedTicks(symbols: string[], { status, prices }: LivePrices): Tick[] {
  return symbols.flatMap((symbol) => {
    const quote = prices[symbol]?.quote;
    if (!quote || (status === "live" && quote.last === null)) return [];
    return [{ symbol, price: quote.last, before: quote.before ?? null }];
  });
}

/** The newest price for each chart: a live one where there is one, or the last stored one. */
export function chartTicks(charts: ChartData[], { prices }: LivePrices): Tick[] {
  return charts.map((chart, index) => {
    const symbol = SYMBOLS[index];
    const [storedAt, , , , stored] = chart.bars[chart.bars.length - 1];
    const { last, lastAt } = prices[symbol]?.quote ?? {};
    const live = last && lastAt && lastAt >= storedAt ? { price: last, at: lastAt } : null;
    const now = live ?? { price: stored, at: storedAt };
    return { symbol, price: now.price, before: closeBefore(chart, now.at)?.price ?? null };
  });
}
