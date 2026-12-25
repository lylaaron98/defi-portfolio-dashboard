import { cents, dollars, shortDollars } from "@/lib/format";
import type { Currency } from "./currencies";

const SIGNS: Partial<Record<Currency, string>> = { USD: "$", SGD: "S$" };

/** Puts the currency where a plain dollar sign would be, so S$5.00 and $5.00 can't be mixed up. */
const marked = (text: string, currency: Currency) =>
  text.replace("$", SIGNS[currency] ?? `${currency} `);

export const money = (value: number, currency: Currency) => marked(dollars(value), currency);
export const shortMoney = (value: number, currency: Currency) =>
  marked(shortDollars(value), currency);
export const signedMoney = (value: number, currency: Currency) =>
  (cents(value) > 0 ? "+" : "") + money(value, currency);
