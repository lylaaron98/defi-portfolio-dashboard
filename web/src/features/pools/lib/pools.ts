/*
 * Sums for simple pools, which hold two tokens of equal value and spread the money across every
 * price. Every answer is an estimate.
 */
export interface PoolDay {
  day: string;
  /** How much of the second token one of the first is worth. */
  price: number;
  /** In dollars. */
  volume: number;
  size: number;
  /** What one unit of each token cost in dollars. */
  dollars: [number, number];
}

/** What's known about any pool from its trades. */
export interface PoolTrading {
  id: string;
  tokens: [string, string];
  days: Pick<PoolDay, "day" | "price" | "volume">[];
}

export interface Pool extends PoolTrading {
  /** The share of each trade the pool keeps, in percent. */
  fee: number;
  exchange: string;
  /** Oldest first. */
  days: PoolDay[];
  /** Your position, if you have one: what it's worth and the fees it has earned. */
  position: { day: string; paid: number; worth: number; fees: number } | null;
}

/** What the network charges for one transaction, in dollars. Every sum is done with both. */
export const NETWORK = { low: 0.8, high: 14 };
export type NetworkFee = keyof typeof NETWORK;

export const pairOf = ({ tokens }: Pick<Pool, "tokens">) => tokens.join(" / ");
export const today = ({ days }: Pool) => days[days.length - 1];

/** What a year of fees would come to at one day's pace, in percent. */
export const yearlyFees = (pool: Pool, { volume, size } = today(pool)) =>
  ((volume * (pool.fee / 100) * 365) / size) * 100;

/**
 * How much less a pool position is worth than simply holding, in percent, once the first token has
 * changed price by `change` percent against the second. Fees aren't counted.
 */
export function impermanentLoss(change: number) {
  const times = 1 + change / 100;
  return ((2 * Math.sqrt(times)) / (1 + times) - 1) * 100;
}

/** A pool position after some days, beside holding the same tokens. The second token stays still. */
export function position(
  pool: Pool,
  {
    deposit,
    change,
    days,
    network,
  }: { deposit: number; change: number; days: number; network: NetworkFee },
) {
  const holding = deposit * (1 + change / 200);
  const loss = (holding * impermanentLoss(change)) / 100;
  const fees = (deposit * yearlyFees(pool) * days) / 36500;
  // One transaction to go in, and one to come out
  const costs = 2 * NETWORK[network];
  return {
    holding,
    loss,
    fees,
    costs,
    worth: holding + loss + fees - costs,
    against: loss + fees - costs,
  };
}

/** What a swap gives. A bigger trade moves the pool's price further against itself. */
export function swap(pool: Pool, from: string, paid: number, on: PoolDay = today(pool)) {
  const first = pool.tokens[0] === from;
  const [inPrice, outPrice] = first ? on.dollars : [on.dollars[1], on.dollars[0]];
  const inside = on.size / 2 / inPrice;
  const outside = on.size / 2 / outPrice;
  const kept = paid * (pool.fee / 100);
  const traded = paid - kept;
  const got = (outside * traded) / (inside + traded);
  const fair = (traded * inPrice) / outPrice;
  return {
    got,
    poolFee: kept * inPrice,
    /** What the trade loses by moving the price, in dollars and in percent. */
    slip: (fair - got) * outPrice,
    impact: fair ? (1 - got / fair) * 100 : 0,
  };
}
