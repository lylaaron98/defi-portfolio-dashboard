/*
 * One total from holdings in several currencies and places. Anything that can't be counted is left out
 * and named, never counted as nothing, and a figure too old to rely on is still counted but named too.
 */
import type { Place } from "@/features/portfolio/lib/holdings";
import { cents } from "@/lib/format";
import { convert, type Currency, type Rates } from "./currencies";

/** What the sums need to know about a holding. */
export interface Counted {
  id: string;
  name: string;
  place: Place;
  /** Below zero for something owed. */
  amount: number;
  price: number | null;
  currency: Currency;
  /** Who holds it, or empty when that isn't known. */
  account: string;
  /** The day its price or balance was right, or empty when that isn't known. */
  asOf: string;
  /** True when an account was asked for it, so it can't be changed by hand. */
  read?: boolean;
}

export type Missing = "price" | "rate" | null;

export interface Line<Each extends Counted = Counted> {
  holding: Each;
  /** In the currency asked for, or null when it can't be worked out. */
  value: number | null;
  missing: Missing;
}

/** How many days a figure can be relied on. Balances come once a month, and prices move every day. */
const MOST_DAYS = { balance: 35, price: 7 };
/** Rates come out each Monday for the week before, so up to 11 days is normal around a holiday. */
const MOST_RATE_DAYS = 14;

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function linesOf<Each extends Counted>(
  holdings: Each[],
  currency: Currency,
  rates: Rates | null,
): Line<Each>[] {
  return holdings.map((holding) => {
    if (holding.price === null) return { holding, value: null, missing: "price" };
    const own = holding.amount * holding.price;
    if (holding.currency === currency) return { holding, value: cents(own), missing: null };
    if (!rates) return { holding, value: null, missing: "rate" };
    return {
      holding,
      value: cents(convert(own, holding.currency, currency, rates)),
      missing: null,
    };
  });
}

export interface Total {
  /** Null when nothing could be counted. */
  total: number | null;
  /** What's held before anything owed is taken off. */
  owned: number;
  /** Zero or more. */
  owed: number;
  noPrice: number;
  noRate: number;
}

export function sumOf(lines: Line[]): Total {
  const values = lines.flatMap(({ value }) => (value === null ? [] : [value]));
  const sum = (some: number[]) => cents(some.reduce((all, each) => all + each, 0));
  return {
    total: values.length ? sum(values) : null,
    owned: sum(values.filter((value) => value > 0)),
    owed: Math.abs(sum(values.filter((value) => value < 0))),
    noPrice: lines.filter(({ missing }) => missing === "price").length,
    noRate: lines.filter(({ missing }) => missing === "rate").length,
  };
}

/** Adds up the lines that share a name. Capital letters don't matter, and the first spelling is shown. */
export function groupsOf<Each extends Counted>(
  lines: Line<Each>[],
  nameOf: (holding: Each) => string,
): { name: string; value: number }[] {
  const groups = new Map<string, { name: string; value: number }>();
  for (const { holding, value } of lines) {
    if (value === null) continue;
    const name = nameOf(holding).trim();
    const key = name.toLowerCase();
    const group = groups.get(key);
    if (group) group.value = cents(group.value + value);
    else groups.set(key, { name, value });
  }
  return [...groups.values()].sort((a, b) => b.value - a.value);
}

export interface Warning {
  holding: Counted;
  kind: "no price" | "twice" | "no date" | "old";
  /** How many days old it is, when that's known. */
  days: number | null;
  /** The account it was also read from, when it may be counted twice. */
  also?: string;
}

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]|\bapp\b/g, "");

/**
 * The account that a typed holding was also read from, if any. Either its account has the same name, or it
 * names no account and is a coin that one holds.
 */
function readFrom(typed: Counted, read: Counted[]) {
  return read.find(({ account, place, name }) => {
    if (place !== typed.place) return false;
    return typed.account.trim()
      ? plain(account) === plain(typed.account)
      : place === "Coins" && plain(name) === plain(typed.name);
  })?.account;
}

/** Every figure that needs another look, the worst first. */
export function warningsOf(holdings: Counted[], today: string): Warning[] {
  const read = holdings.filter((each) => each.read);
  const twice = holdings.flatMap((holding): Warning[] => {
    // One with no price isn't in the total at all
    if (holding.read || holding.price === null) return [];
    const also = readFrom(holding, read);
    return also ? [{ holding, kind: "twice", days: null, also }] : [];
  });
  const found = holdings.flatMap((holding): Warning[] => {
    if (holding.price === null) return [{ holding, kind: "no price", days: null }];
    if (!holding.asOf) return [{ holding, kind: "no date", days: null }];
    const days = daysBetween(holding.asOf, today);
    const most =
      holding.place === "Cash" || holding.place === "Loans" ? MOST_DAYS.balance : MOST_DAYS.price;
    return days > most ? [{ holding, kind: "old", days }] : [];
  });
  const order = { twice: 0, "no price": 1, old: 2, "no date": 3 };
  return [...twice, ...found].sort(
    (a, b) => order[a.kind] - order[b.kind] || (b.days ?? 0) - (a.days ?? 0),
  );
}

export const ratesAreOld = ({ day }: Rates, today: string) =>
  daysBetween(day, today) > MOST_RATE_DAYS;

export interface Risk {
  /** The one thing with the most money in it, added up across every account. Cash and loans aside. */
  biggest: { name: string; value: number; share: number; places: number } | null;
  /** What's in other currencies, after taking off what's owed in them. */
  abroad: number;
  owedShare: number | null;
}

export function riskOf(lines: Line[], currency: Currency): Risk {
  const { owned, owed } = sumOf(lines);
  const own = lines.filter(({ holding }) => holding.place !== "Cash" && holding.place !== "Loans");
  const [top] = groupsOf(own, ({ name }) => name);
  const same = own.filter(
    ({ holding }) => holding.name.trim().toLowerCase() === top?.name.toLowerCase(),
  );
  return {
    biggest:
      top && top.value > 0
        ? {
            ...top,
            share: (top.value / owned) * 100,
            places: new Set(same.map(({ holding }) => holding.account.trim().toLowerCase())).size,
          }
        : null,
    abroad: cents(
      lines.reduce(
        (sum, { holding, value }) => sum + (holding.currency === currency ? 0 : (value ?? 0)),
        0,
      ),
    ),
    owedShare: owned ? (owed / owned) * 100 : null,
  };
}
