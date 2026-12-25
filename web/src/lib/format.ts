/*
 * One way of writing numbers and dates on every page. The language is fixed, so the server and the
 * browser always write the same thing.
 */
const dollarFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const wholeFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
/** To the cent, so that amounts add up as shown. */
export const cents = (value: number) => Math.round(value * 100) / 100;

const minus = (text: string) => text.replace("-", "−");

export const dollars = (value: number) => minus(dollarFormat.format(cents(value) || 0));
export const wholeDollars = (value: number) => minus(wholeFormat.format(Math.round(value) || 0));

/** Such as $24M. Done by hand, because browsers and the server can differ on "$24M" or "$24.0M". */
export function shortDollars(value: number) {
  const [size, name] =
    value >= 1e9 ? [1e9, "B"] : value >= 1e6 ? [1e6, "M"] : value >= 1e3 ? [1e3, "K"] : [1, ""];
  return `$${Number((value / Number(size)).toFixed(1))}${name}`;
}

export const signedDollars = (value: number) => (cents(value) > 0 ? "+" : "") + dollars(value);

/** `value` is already a percentage, such as 5.72. */
export const percent = (value: number, digits = 2) =>
  minus(`${(Number(value.toFixed(digits)) || 0).toFixed(digits)}%`);
export const signedPercent = (value: number, digits = 2) =>
  (Number(value.toFixed(digits)) > 0 ? "+" : "") + percent(value, digits);

export const amount = (value: number, digits = 4) =>
  minus(value.toLocaleString("en-US", { maximumFractionDigits: digits }));

/** Always this many digits after the point, so a column lines up. */
export const decimal = (value: number, digits: number) =>
  minus(
    value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  );

const named = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
  return (date: string) => format.format(Date.parse(date));
};

/** These take a date such as 2026-01-07. */
export const shortDay = named({ day: "numeric", month: "short" });
export const fullDay = named({ day: "numeric", month: "short", year: "numeric" });
export const monthYear = named({ month: "short", year: "numeric" });
export const weekday = named({ weekday: "short", day: "numeric", month: "short" });

export type Tone = "gain" | "loss" | undefined;

/** Up, down or neither, once rounded the way it's shown. */
export const toneOf = (value: number): Tone => {
  const shown = cents(value);
  return shown > 0 ? "gain" : shown < 0 ? "loss" : undefined;
};
