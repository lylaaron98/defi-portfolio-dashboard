/*
 * What a share's past prices add up to: its gains over time, its falls, and how much it moves in a
 * day. It only uses prices at the end of finished days, so nothing here changes with a live price.
 */
import { type Bar, newYorkDate } from "./chart-data";

export interface DayPrice {
  /** The date in New York, such as 2026-01-07. */
  day: string;
  price: number;
}

/** The last price of each day, oldest first. */
export function dayPrices(bars: Bar[]): DayPrice[] {
  const days = new Map<string, number>();
  for (const [at, , , , close] of bars) days.set(newYorkDate(at), close);
  return [...days].map(([day, price]) => ({ day, price }));
}

const change = (from: number, to: number) => (to / from - 1) * 100;

const DAY = 86_400_000;
const written = (at: number) => new Date(at).toISOString().slice(0, 10);

/** The same date some months earlier, or that month's last day when it has no such date. */
function monthsBefore(day: string, months: number) {
  const [year, month, date] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return written(Date.UTC(year, month - 1 - months, Math.min(date, last)));
}

const PERIODS: { name: string; start: (last: string) => string }[] = [
  { name: "1 week", start: (last) => written(Date.parse(last) - 7 * DAY) },
  { name: "1 month", start: (last) => monthsBefore(last, 1) },
  { name: "3 months", start: (last) => monthsBefore(last, 3) },
  { name: "6 months", start: (last) => monthsBefore(last, 6) },
  { name: "1 year", start: (last) => monthsBefore(last, 12) },
  { name: "2 years", start: (last) => monthsBefore(last, 24) },
];
/** Prices for two years can start a few days short of them, after a weekend or a holiday. */
const SHORT = 5 * DAY;

/** The change over each period the prices go back far enough for. */
export function gains(days: DayPrice[]) {
  const last = days[days.length - 1];
  return PERIODS.flatMap(({ name, start }) => {
    const wanted = start(last.day);
    const near = Date.parse(days[0].day) - Date.parse(wanted) <= SHORT ? days[0] : undefined;
    const from = days.findLast(({ day }) => day <= wanted) ?? near;
    return from && from !== last
      ? [{ name, from: from.day, change: change(from.price, last.price) }]
      : [];
  });
}

/** How far below its highest price so far each day ended, and the worst of it. */
export function falls(days: DayPrice[]) {
  let top = days[0];
  let worst = { change: 0, from: top, to: top };
  const below = days.map((each) => {
    if (each.price >= top.price) top = each;
    const now = change(top.price, each.price);
    if (now < worst.change) worst = { change: now, from: top, to: each };
    return now;
  });
  const back = days.find(({ day, price }) => day > worst.to.day && price >= worst.from.price);
  return { below, worst: worst.change < 0 ? { ...worst, back: back?.day ?? null } : null };
}

export interface DayMove {
  day: string;
  change: number;
}

export const moves = (days: DayPrice[]): DayMove[] =>
  days.slice(1).map(({ day, price }, index) => ({ day, change: change(days[index].price, price) }));

const average = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

/** How far a day usually ends from the day before, either way, in percent. */
export const usualMove = (all: DayMove[]) => average(all.map((each) => Math.abs(each.change)));

/** Each month's change from the end of the month before. The first has nothing to start from. */
export function monthly(days: DayPrice[]) {
  const ends = new Map<string, number>();
  for (const { day, price } of days) ends.set(day.slice(0, 7), price);
  const months = [...ends];
  return months
    .slice(1)
    .map(([month, price], index) => ({ month, change: change(months[index][1], price) }));
}

/**
 * A day whose price changed so much that the share was probably split. Prices aren't adjusted for that,
 * so everything worked out across it would be wrong.
 */
export const likelySplit = (days: DayPrice[]) =>
  moves(days).find((each) => each.change <= -45 || each.change >= 80) ?? null;

/** Two shares over the days both have a price, as the change since the first of those days. */
export function together(first: DayPrice[], second: DayPrice[]) {
  const other = new Map(second.map(({ day, price }) => [day, price]));
  const shared = first.filter(({ day }) => other.has(day));
  const pair = [shared, shared.map(({ day }) => ({ day, price: other.get(day)! }))];
  const [a, b] = pair.map(moves);
  const same = a.filter((each, index) => Math.sign(each.change) === Math.sign(b[index].change));
  return {
    days: shared.map(({ day }) => day),
    prices: pair,
    changes: pair.map((all) => all.map(({ price }) => change(all[0].price, price))),
    /** The part of days both ended up or both ended down, in percent. */
    sameWay: a.length ? (same.length / a.length) * 100 : null,
  };
}
