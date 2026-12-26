/*
 * The latest genuine QQQ and SPY prices, to value the demo's shares with. They follow the same rules as
 * Markets: the owner's computer, or an admin who has connected a source.
 */
import {
  chartSchema,
  closeBefore,
  type PriceSymbol,
  SYMBOLS,
} from "@/features/prices/lib/chart-data";
import type { SharePrice, SharePrices } from "@/features/portfolio/lib/share-prices";
import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { priceConnection, sitePrices } from "@/server/site-prices";
import { headers } from "next/headers";

const LONGEST_WAIT = 8_000;

async function fromEngine(): Promise<SharePrices | null> {
  const charts = await Promise.all(
    SYMBOLS.map(async (symbol) => {
      const signal = AbortSignal.timeout(LONGEST_WAIT);
      const answer = await askEngine(`/chart?symbol=${symbol}&range=1d`, signal);
      if (!answer.ok) throw new Error("No prices");
      return chartSchema.parse(await answer.json());
    }),
  );
  const [{ source }] = charts;
  // The engine has made-up prices of its own
  if (source === null || source === "sample") return null;
  const prices = charts.map((chart): SharePrice => {
    const [at, , , , now] = chart.bars[chart.bars.length - 1];
    return { now, at, before: closeBefore(chart, at)?.price ?? null };
  });
  return { source, prices: named(prices) };
}

const named = (prices: SharePrice[]) =>
  Object.fromEntries(SYMBOLS.map((symbol, index) => [symbol, prices[index]])) as Record<
    PriceSymbol,
    SharePrice
  >;

/** Null where only samples may show, and "failed" when there should have been prices. */
export async function sharePrices(): Promise<SharePrices | "failed" | null> {
  const asked = { headers: await headers() };
  try {
    if (realPricesAllowed(asked) && !(await refusal("owner"))) return await fromEngine();
    const [prices, connection] = [await sitePrices(asked), await priceConnection(asked)];
    if (!prices || !connection) return null;
    const quotes = await prices.quotes([...SYMBOLS]);
    const found = SYMBOLS.map((symbol): SharePrice => {
      const { last, lastAt, before } = quotes.find((quote) => quote.symbol === symbol)!;
      if (last === null || lastAt === null) throw new Error("No price");
      return { now: last, at: lastAt, before: before ?? null };
    });
    return { source: connection.source, prices: named(found), live: true };
  } catch {
    return "failed";
  }
}
