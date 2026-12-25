/*
 * What it costs to buy an option and sell it again, and how far its share has to move to earn that
 * back. The gap is what's lost by buying at the asking price and selling at the bid.
 */
import { cents } from "@/lib/format";
import { type Fees, orderFee } from "./fees";
import { shareFor, type Terms, volatilityFrom, worthAtExpiry } from "./pricing";

export const SHARES_EACH = 100;
const TRADING_DAYS = 252;

export interface Quote extends Omit<Terms, "volatility"> {
  bid: number;
  ask: number;
}

export interface BreakEven {
  /** Days from now until it's sold. */
  after: number;
  /** The share price needed. Null when no price would be enough. */
  share: number | null;
}

/** What's lost by buying and selling straight away, in dollars and as a percentage of the price paid. */
export function roundTrip(
  { bid, ask }: Pick<Quote, "bid" | "ask">,
  contracts: number,
  fees: Fees | null,
) {
  const shares = contracts * SHARES_EACH;
  const paid = cents(ask * shares);
  const gap = cents((ask - bid) * shares);
  // The same charges apply to buying and to selling
  const fee = fees ? orderFee(fees, contracts) : 0;
  const total = cents(gap + 2 * fee);
  return { paid, gap, fee, total, percent: paid ? (total / paid) * 100 : 0 };
}

/**
 * The share price needed to get everything back, if it's sold today, halfway and on its last day.
 * Before the last day this assumes the gap and the expected movement stay as they are now. On the last
 * day it's taken as sold for exactly what it would pay.
 */
export function breakEvens(quote: Quote, contracts: number, fees: Fees | null) {
  const { kind, share, strike, days, rate, bid, ask } = quote;
  const { fee } = roundTrip(quote, contracts, fees);
  const needed = ask + (2 * fee) / (contracts * SHARES_EACH);
  const volatility = volatilityFrom((bid + ask) / 2, { kind, share, strike, days, rate });
  const last = kind === "call" ? strike + needed : strike - needed;
  const evens: BreakEven[] = [];
  if (volatility !== null) {
    const half = (ask - bid) / 2;
    const early = days >= 4 ? [0, Math.floor(days / 2)] : [0];
    for (const after of early) {
      const terms = { kind, strike, days: days - after, volatility, rate };
      evens.push({ after, share: shareFor(needed + half, terms) });
    }
  }
  evens.push({ after: days, share: last > 0 ? last : null });
  return {
    evens,
    /** How far the share moves on a usual day, going by this option's price. */
    usualMove: volatility === null ? null : (share * volatility) / Math.sqrt(TRADING_DAYS),
  };
}

/** The share and option prices can't both be current when the option costs less than it would pay. */
export const looksOld = ({ kind, share, strike, ask }: Quote) =>
  ask < cents(worthAtExpiry(kind, share, strike));
