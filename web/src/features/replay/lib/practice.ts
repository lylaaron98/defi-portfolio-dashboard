import { cents } from "@/lib/format";
import type { OwnTrade } from "@/features/own-figures/lib/fields";
import { minuteEnd } from "./levels";
import type { Minute, Session } from "./types";

export interface Order {
  /** The last minute that had ended when the order was placed. */
  seen: number;
  side: "buy" | "sell";
}

export const SHARES = 100;
/** Half the assumed gap on each side, and a fee for each order. Both are made-up examples. */
const HALF_GAP = 0.01;
const FEE = 1;

/** An order fills at the start of the next minute, at a price nobody had seen when it was placed. */
export const fillOf = ({ seen, side }: Order, minutes: Minute[]) => ({
  side,
  index: seen + 1,
  price: cents(minutes[seen + 1].open + (side === "buy" ? HALF_GAP : -HALF_GAP)),
});

/** Where practice orders stand after the minute `now` has ended. */
export function standing(orders: Order[], minutes: Minute[], now: number) {
  const fills = orders.map((order) => fillOf(order, minutes)).filter(({ index }) => index <= now);
  let holding = 0;
  let cash = 0;
  for (const { side, price } of fills) {
    const shares = side === "buy" ? SHARES : -SHARES;
    holding += shares;
    cash -= shares * price + FEE;
  }
  return {
    fills,
    holding,
    waiting: fills.length < orders.length,
    result: cents(cash + holding * minutes[now].close),
  };
}

type Fill = ReturnType<typeof fillOf>;

/** The simulation in the demo account that practice trades are kept in. */
export const PRACTICE = "Replay practice";

/** Pairs each order with the earliest one it closed. What's still open is left out. */
export function tradesFrom(fills: Fill[], { symbol, day }: Pick<Session, "symbol" | "day">) {
  const open: Fill[] = [];
  const trades: OwnTrade[] = [];
  for (const fill of fills) {
    if (!open.length || open[0].side === fill.side) {
      open.push(fill);
      continue;
    }
    const first = open.shift()!;
    const [bought, sold] = fill.side === "sell" ? [first, fill] : [fill, first];
    trades.push({
      simulation: PRACTICE,
      day,
      boughtAt: minuteEnd(bought.index - 1),
      soldAt: minuteEnd(sold.index - 1),
      name: symbol,
      bought: bought.price,
      sold: sold.price,
      shares: SHARES,
      fees: 2 * FEE,
      note: "",
    });
  }
  return trades;
}
