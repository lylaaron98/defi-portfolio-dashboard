// SYNTHETIC: made-up exchange rates
import { CODES, type Rates, type RatesAnswer } from "@/features/money/lib/currencies";

export const RATES: Rates = {
  day: "2026-01-02",
  perDollar: {
    ...(Object.fromEntries(CODES.map((code) => [code, 10])) as Rates["perDollar"]),
    USD: 1,
    SGD: 1.5,
    EUR: 0.5,
  },
};

/** Stands in for the real source, which no test may ask. */
export const exchangeRates = async (): Promise<RatesAnswer> => ({ rates: RATES, old: false });
