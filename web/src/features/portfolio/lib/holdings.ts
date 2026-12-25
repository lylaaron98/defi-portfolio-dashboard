import { convert, type Currency, type Rates } from "@/features/money/lib/currencies";
import { cents } from "@/lib/format";

export const PLACES = ["Cash", "Coins", "Shares and options", "Vaults", "Pools", "Loans"] as const;
export type Place = (typeof PLACES)[number];

export interface Holding {
  id: string;
  name: string;
  place: Place;
  detail: string;
  amount: number;
  /** Null when no price is known. It's then left out of every total, not counted as nothing. */
  price: number | null;
  /** What its price is in. */
  currency: Currency;
  /** Who holds it, or empty when that isn't known. */
  account: string;
  /** The day its price or balance was right, or empty when that isn't known. */
  asOf: string;
  /** Change since the day before, in percent. */
  change: number | null;
  /** True when an account was asked for it, so it can't be changed by hand. */
  read?: boolean;
}

/** How much there is in each currency. */
export type Amounts = Partial<Record<Currency, number>>;

export interface Holdings {
  holdings: Holding[];
  /** What it all came to at the end of each day, oldest first. The last one is now. */
  history: { day: string; amounts: Amounts }[];
}

export const worth = ({ amount, price }: Holding) =>
  price === null ? null : cents(amount * price);

export function amountsOf(holdings: Holding[]): Amounts {
  const amounts: Amounts = {};
  for (const holding of holdings) {
    const value = worth(holding);
    if (value !== null) {
      amounts[holding.currency] = cents((amounts[holding.currency] ?? 0) + value);
    }
  }
  return amounts;
}

/** One day's amounts in one currency, or null when a rate is missing. */
export function totalIn(amounts: Amounts, currency: Currency, rates: Rates | null) {
  let total = 0;
  for (const [from, value] of Object.entries(amounts) as [Currency, number][]) {
    if (from !== currency && !rates) return null;
    total += rates ? convert(value, from, currency, rates) : value;
  }
  return cents(total);
}

/** What the last day's price change was worth, in the holding's own currency. */
export const dayChange = (holding: Holding) => {
  const now = worth(holding);
  return now === null || holding.change === null
    ? null
    : cents(now - now / (1 + holding.change / 100));
};
