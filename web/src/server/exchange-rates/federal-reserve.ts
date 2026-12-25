import { CODES, CURRENCIES, type Currency, type Rates } from "@/features/money/lib/currencies";

export const ADDRESS = "https://www.federalreserve.gov/releases/h10/current/";

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

const textOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();

/** The page writes "Dec. 18" and leaves the year to its release date, a few days later. */
function dayOf(heading: string, released: Date): string {
  const found = /^([a-z]{3})[a-z]*\.? (\d{1,2})$/i.exec(heading);
  const month = MONTHS.indexOf(found?.[1].toLowerCase() ?? "");
  if (!found || month < 0) throw new Error("A date in the exchange rates can’t be read");
  const year = released.getUTCFullYear() - (month > released.getUTCMonth() ? 1 : 0);
  return new Date(Date.UTC(year, month, Number(found[2]))).toISOString().slice(0, 10);
}

/**
 * Reads the weekly page. It takes the latest day on which every currency has a rate, so that all of
 * them are from the same day. Anything unexpected is an error, never a guess.
 */
export function ratesFrom(page: string): Rates {
  const release = /Release Date:\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(page);
  const released = new Date(`${release?.[1]} UTC`);
  if (Number.isNaN(released.getTime())) throw new Error("The exchange rates have no release date");

  const rows = [...page.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) =>
    [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(([, cell]) => textOf(cell)),
  );
  const head = rows.find(([first, second]) => first === "COUNTRY" && second === "CURRENCY");
  if (!head) throw new Error("The exchange rates aren’t laid out as expected");

  // A star marks the ones given as dollars for each unit, instead of units for each dollar
  const perDollar = (code: Currency, column: number) => {
    const { fed } = CURRENCIES[code];
    if (!fed) return 1;
    const row = rows.find(([country]) => country?.replace(/^\*\s*/, "") === fed);
    const rate = Number(row?.[column]);
    if (!row || !Number.isFinite(rate) || rate <= 0) return null;
    return row[0].startsWith("*") ? 1 / rate : rate;
  };

  for (let column = head.length - 1; column >= 2; column -= 1) {
    const found = CODES.map((code) => [code, perDollar(code, column)] as const);
    if (found.every(([, rate]) => rate !== null)) {
      return {
        day: dayOf(head[column], released),
        perDollar: Object.fromEntries(found) as Rates["perDollar"],
      };
    }
  }
  throw new Error("No day has every exchange rate");
}
