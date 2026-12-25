/*
 * What an option is worth by the Black-Scholes formula, and how that changes. It assumes the share
 * pays nothing before the expiry, so every answer is an estimate.
 */
export type OptionKind = "call" | "put";

/** Interest over a year. An estimate, because no source here gives it. */
export const RATE = 0.04;

export interface Terms {
  kind: OptionKind;
  share: number;
  strike: number;
  /** Days left until it expires. */
  days: number;
  /** Expected movement over a year, where 0.2 is 20%. */
  volatility: number;
  /** Interest over a year, where 0.04 is 4%. */
  rate: number;
}

/** The chance of a normal value below `x`, by Abramowitz and Stegun 26.2.17. */
export function below(x: number): number {
  if (x < 0) return 1 - below(-x);
  const k = 1 / (1 + 0.2316419 * x);
  const tail =
    k *
    (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return 1 - density(x) * tail;
}

const density = (x: number) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);

/** What it pays if it expires with the share at this price. */
export const worthAtExpiry = (kind: OptionKind, share: number, strike: number) =>
  Math.max(kind === "call" ? share - strike : strike - share, 0);

/** Halves the space between two numbers until it finds where `enough` starts to be true. */
function search(from: number, to: number, enough: (at: number) => boolean) {
  for (let step = 0; step < 60; step++) {
    const middle = (from + to) / 2;
    if (enough(middle)) to = middle;
    else from = middle;
  }
  return to;
}

/** The movement over a year that gives an option this price. Null when no movement would. */
export function volatilityFrom(value: number, terms: Omit<Terms, "volatility">) {
  const { kind, share, strike, days } = terms;
  const most = 10;
  const at = (volatility: number) => priceOption({ ...terms, volatility }).value;
  if (days <= 0 || value <= worthAtExpiry(kind, share, strike)) return null;
  if (value <= at(0.001) || value > at(most)) return null;
  return search(0.001, most, (volatility) => at(volatility) >= value);
}

/** The share price at which an option is worth this much. Null when a put never could be. */
export function shareFor(
  value: number,
  { kind, strike, days, volatility, rate }: Omit<Terms, "share">,
) {
  // It can be used at any time, so it's never worth less than that would pay
  const worth = (share: number) =>
    Math.max(
      priceOption({ kind, share, strike, days, volatility, rate }).value,
      worthAtExpiry(kind, share, strike),
    );
  if (kind === "call") return search(1e-6, strike + value, (share) => worth(share) >= value);
  if (value > strike) return null;
  // A put gains as the share falls, so this looks from the top down
  return -search(-(strike + value) * 20, -1e-6, (share) => worth(-share) >= value);
}

export function priceOption({ kind, share, strike, days, volatility, rate }: Terms) {
  if (days <= 0) {
    return { value: worthAtExpiry(kind, share, strike), delta: 0, gamma: 0, theta: 0, vega: 0 };
  }
  const years = days / 365;
  const spread = volatility * Math.sqrt(years);
  const d1 = (Math.log(share / strike) + (rate + volatility ** 2 / 2) * years) / spread;
  const d2 = d1 - spread;
  const later = strike * Math.exp(-rate * years);
  const sign = kind === "call" ? 1 : -1;
  const decay = (-share * density(d1) * volatility) / (2 * Math.sqrt(years));
  return {
    value: Math.max(sign * (share * below(sign * d1) - later * below(sign * d2)), 0),
    /** Change in value when the share rises $1. */
    delta: sign * below(sign * d1),
    /** Change in delta when the share rises $1. */
    gamma: density(d1) / (share * spread),
    /** Change in value over one day. */
    theta: (decay - sign * rate * later * below(sign * d2)) / 365,
    /** Change in value when volatility rises by one percentage point. */
    vega: (share * density(d1) * Math.sqrt(years)) / 100,
  };
}
