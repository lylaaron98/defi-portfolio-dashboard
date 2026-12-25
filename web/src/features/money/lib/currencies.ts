/*
 * The currencies a holding can be in. Each has an official rate every week, and `fed` is what the
 * Federal Reserve calls it there.
 */
export const CURRENCIES = {
  SGD: { name: "Singapore dollars", fed: "SINGAPORE" },
  USD: { name: "US dollars", fed: null },
  EUR: { name: "Euros", fed: "EMU MEMBERS" },
  GBP: { name: "British pounds", fed: "UNITED KINGDOM" },
  HKD: { name: "Hong Kong dollars", fed: "HONG KONG" },
  JPY: { name: "Japanese yen", fed: "JAPAN" },
  CNY: { name: "Chinese yuan", fed: "CHINA, P.R." },
  MYR: { name: "Malaysian ringgit", fed: "MALAYSIA" },
  AUD: { name: "Australian dollars", fed: "AUSTRALIA" },
  CAD: { name: "Canadian dollars", fed: "CANADA" },
  CHF: { name: "Swiss francs", fed: "SWITZERLAND" },
  INR: { name: "Indian rupees", fed: "INDIA" },
  KRW: { name: "Korean won", fed: "SOUTH KOREA" },
  NZD: { name: "New Zealand dollars", fed: "NEW ZEALAND" },
  THB: { name: "Thai baht", fed: "THAILAND" },
  TWD: { name: "Taiwan dollars", fed: "TAIWAN" },
} as const satisfies Record<string, { name: string; fed: string | null }>;

export type Currency = keyof typeof CURRENCIES;
export const CODES = Object.keys(CURRENCIES) as Currency[];

export interface Rates {
  /** The day they were set, such as 2026-01-07. */
  day: string;
  /** How much of each currency one US dollar buys. */
  perDollar: Record<Currency, number>;
}

/** The rates, or why there are none. */
export type RatesAnswer =
  | { rates: Rates; old: boolean; problem?: undefined }
  | { rates: null; old?: undefined; problem: string };

export const convert = (value: number, from: Currency, to: Currency, { perDollar }: Rates) =>
  from === to ? value : (value / perDollar[from]) * perDollar[to];
