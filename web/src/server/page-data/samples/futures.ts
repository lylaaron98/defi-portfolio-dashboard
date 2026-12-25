// SYNTHETIC: made-up futures prices, worked out from the made-up share prices. The contract sizes and
// dates are the exchange's real ones. The June contract ends on a Thursday, before a holiday.
import { fairValue, type Size, toTick } from "@/features/futures/lib/futures";
import type { FuturesMarket } from "@/features/futures/lib/types";
import { RATE } from "@/features/options/lib/pricing";
import { samplePrice, SESSION } from "@/features/prices/lib/sample-prices";
import { cents } from "@/lib/format";
import { seeded, TODAY, tradingDays } from "./made-up";

const MONTHS = [
  { expires: "2026-03-20", code: "H26", busy: 1 },
  { expires: "2026-06-18", code: "M26", busy: 0.04 },
  { expires: "2026-09-18", code: "U26", busy: 0.006 },
  { expires: "2026-12-18", code: "Z26", busy: 0.002 },
];

const MARKETS = [
  {
    index: "Nasdaq-100",
    fund: "QQQ",
    symbols: { micro: "MNQ", mini: "NQ" },
    perPoint: { micro: 2, mini: 20 },
    /** Index points for each dollar of the fund's price. */
    times: 40,
    payout: 0.007,
    held: 0.07,
  },
  {
    index: "S&P 500",
    fund: "SPY",
    symbols: { micro: "MES", mini: "ES" },
    perPoint: { micro: 5, mini: 50 },
    times: 10,
    payout: 0.012,
    held: 0.06,
  },
] as const;

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export function sampleFutures(): FuturesMarket[] {
  const dates = tradingDays(60);
  return MARKETS.map(({ index, fund, symbols, perPoint, times, payout, held }, place) => {
    const random = seeded(83 + place);
    const levels = dates.map((_, day) =>
      cents(samplePrice(fund, (day + 1 - dates.length) * SESSION) * times),
    );
    const level = levels[levels.length - 1];
    const depositFor = (size: Size) => {
      const keep = Math.round(level * perPoint[size] * held);
      return { keep, open: Math.round(keep * 1.1) };
    };
    const tradedAs = (busy: number, contracts: number) => ({
      volume: Math.round(contracts * busy * (0.7 + random() * 0.6)),
      open: Math.round(contracts * busy * (0.3 + random() * 0.2)),
    });

    return {
      index,
      fund,
      symbols,
      perPoint,
      deposits: { micro: depositFor("micro"), mini: depositFor("mini") },
      dates,
      levels,
      rate: RATE,
      months: MONTHS.map(({ expires, code, busy }) => {
        const dividendsFrom = (day: number) =>
          (levels[day] * payout * daysBetween(dates[day], expires)) / 365;
        return {
          expires,
          code,
          days: daysBetween(TODAY, expires),
          // Real prices sit close to the fair value, but rarely on it
          prices: levels.map((at, day) => {
            const days = daysBetween(dates[day], expires);
            const terms = { level: at, rate: RATE, days, dividends: dividendsFrom(day) };
            return toTick(fairValue(terms).value + (random() - 0.5) * level * 0.0006);
          }),
          dividends: cents(dividendsFrom(dates.length - 1)),
          sizes: { micro: tradedAs(busy, 1_400_000), mini: tradedAs(busy, 520_000) },
        };
      }),
    };
  });
}
