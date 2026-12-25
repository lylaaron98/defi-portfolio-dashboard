import { cents, dollars, shortDollars } from "@/lib/format";
import type { Currency } from "./currencies";

const SIGNS: Partial<Record<Currency, string>> = { USD: "$", SGD: "S$" };

/** Two digits after the point, or more when the value needs them. */
const longer = (value: number, digits: number) =>
  value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits });

/** Puts the currency where a plain dollar sign would be, so S$5.00 and $5.00 can't be mixed up. */
const marked = (text: string, currency: Currency) =>
  text.replace("$", SIGNS[currency] ?? `${currency} `);

/** `digits` over two is for the price of a coin worth less than a cent. */
export const money = (value: number, currency: Currency, digits = 2) =>
  marked(digits > 2 && value > 0 ? `$${longer(value, digits)}` : dollars(value), currency);
export const shortMoney = (value: number, currency: Currency) =>
  marked(shortDollars(value), currency);
export const signedMoney = (value: number, currency: Currency) =>
  (cents(value) > 0 ? "+" : "") + money(value, currency);
