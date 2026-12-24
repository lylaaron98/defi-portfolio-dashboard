/*
 * What an option is worth by the Black-Scholes formula, and how that changes. It assumes the share
 * pays nothing before the expiry, so every answer is an estimate.
 */
export type OptionKind = "call" | "put";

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
function below(x: number): number {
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
