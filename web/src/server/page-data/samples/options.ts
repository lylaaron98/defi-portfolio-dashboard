// SYNTHETIC: made-up option prices, worked out from the made-up share prices
import { samplePrice } from "@/features/prices/lib/sample-prices";
import { type PriceSymbol, SYMBOLS } from "@/features/prices/lib/chart-data";
import { type OptionKind, priceOption } from "@/features/options/lib/pricing";
import type { OptionChain, Priced } from "@/features/options/lib/types";
import { cents } from "@/lib/format";
import { seeded, TODAY } from "./made-up";

export const RATE = 0.04;
const DATES = ["2026-01-09", "2026-01-16", "2026-02-20", "2026-03-20"];

/** Volatility is higher away from the share price, and more so below it, as it usually is. */
const volatilityAt = (share: number, strike: number, days: number) => {
  const away = Math.log(strike / share);
  return 0.17 + 0.02 * Math.sqrt(days / 365) - 0.32 * away + 2.4 * away ** 2;
};

function contract(
  symbol: PriceSymbol,
  kind: OptionKind,
  date: string,
  days: number,
  strike: number,
  random: () => number,
): Priced & { bid: number } {
  const share = samplePrice(symbol, 0);
  const volatility = volatilityAt(share, strike, days);
  const { value } = priceOption({ kind, share, strike, days, volatility, rate: RATE });
  const half = Math.max(0.01, value * 0.012);
  const near = Math.exp(-(((strike - share) / 4) ** 2));
  return {
    id: `${symbol} ${date} ${strike} ${kind}`,
    kind,
    strike,
    bid: Math.max(cents(value - half), 0),
    ask: cents(value + half),
    volatility,
    volume: Math.round((40 + 9000 * near) * (0.4 + random())),
    open: Math.round((600 + 31000 * near) * (0.5 + random())),
  };
}

export function sampleOptions(): OptionChain[] {
  return SYMBOLS.map((symbol, index) => {
    const random = seeded(71 + index);
    const share = samplePrice(symbol, 0);
    const middle = Math.round(share);
    return {
      symbol,
      share,
      day: TODAY,
      rate: RATE,
      expiries: DATES.map((date) => {
        const days = (Date.parse(date) - Date.parse(TODAY)) / 86_400_000;
        const strikes = Array.from({ length: 13 }, (_, place) => middle - 6 + place);
        return {
          date,
          days,
          contracts: (["call", "put"] as const).flatMap((kind) =>
            strikes.map((strike) => contract(symbol, kind, date, days, strike, random)),
          ),
        };
      }),
    };
  });
}
