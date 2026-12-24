/*
 * The sums behind an index future: what it should cost next to its index, and what a price change
 * does to the money in an account.
 */
import { cents } from "@/lib/format";
import type { Deposit } from "./types";

export const SIZES = ["micro", "mini"] as const;
export type Size = (typeof SIZES)[number];
export type Side = "buy" | "sell";

/** The smallest price change, in points. */
export const TICK = 0.25;
export const toTick = (price: number) => Math.round(price / TICK) * TICK;

export interface FairTerms {
  level: number;
  /** Interest over a year, where 0.04 is 4%. */
  rate: number;
  days: number;
  /** Index points paid out before it expires. */
  dividends: number;
}

/** The exchange's own formula. Interest counts a year as 360 days. */
export function fairValue({ level, rate, days, dividends }: FairTerms) {
  const interest = level * rate * (days / 360);
  return { interest, value: level + interest - dividends };
}

export interface Position {
  side: Side;
  count: number;
  /** The price it was opened at, in points. */
  price: number;
  perPoint: number;
  /** Everything in the account when it was opened. */
  money: number;
  deposit: Deposit;
}

export function positionOf({ side, count, price, perPoint, money, deposit }: Position) {
  const way = side === "buy" ? 1 : -1;
  const eachPoint = perPoint * count;
  const toOpen = cents(deposit.open * count);
  const toKeep = cents(deposit.keep * count);
  /** The price at which this much is left, or null if a price can't get there. */
  const priceWith = (left: number) => {
    if (!eachPoint) return null;
    const at = price - (way * (money - left)) / eachPoint;
    return at > 0 ? at : null;
  };
  return {
    controls: cents(price * eachPoint),
    eachPoint,
    toOpen,
    toKeep,
    canOpen: count > 0 && money >= toOpen,
    /** The money in the account once the future is at this price. */
    moneyAt: (at: number) => cents(money + way * (at - price) * eachPoint),
    asksAt: priceWith(toKeep),
    emptyAt: priceWith(0),
  };
}
