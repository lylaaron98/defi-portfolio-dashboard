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
  /** Change since the day before, in percent. */
  change: number | null;
}

export interface Holdings {
  holdings: Holding[];
  /** The total at the end of each day, oldest first. The last one is now. */
  history: { day: string; total: number }[];
}

export const worth = ({ amount, price }: Holding) =>
  price === null ? null : cents(amount * price);

export const totalOf = (holdings: Holding[]) =>
  cents(holdings.reduce((sum, holding) => sum + (worth(holding) ?? 0), 0));

/** What the last day's price change was worth in dollars. */
export const dayChange = (holding: Holding) => {
  const now = worth(holding);
  return now === null || holding.change === null
    ? null
    : cents(now - now / (1 + holding.change / 100));
};
