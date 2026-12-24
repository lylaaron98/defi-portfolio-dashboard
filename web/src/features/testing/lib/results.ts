import { cents } from "@/lib/format";
import type { Gap, Trade } from "./types";

/** With fewer trades than this, luck explains the result as well as the rule does. */
export const ENOUGH_TRADES = 30;

export const beforeCosts = ({ bought, sold, shares }: Trade) => cents((sold - bought) * shares);

/** What a trade made once its gap and fees are paid. */
export const afterCosts = (trade: Trade, gap: Gap) =>
  cents(beforeCosts(trade) - trade.gapCost[gap] - trade.fees);

/** The running total after each trade, starting from nothing. */
export function runningTotal(trades: Trade[], gap: Gap) {
  const totals = [0];
  for (const trade of trades) {
    totals.push(cents(totals[totals.length - 1] + afterCosts(trade, gap)));
  }
  return totals;
}

const average = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

export function summarise(trades: Trade[], gap: Gap) {
  const results = trades.map((trade) => afterCosts(trade, gap));
  const totals = runningTotal(trades, gap);
  const gains = results.filter((result) => result > 0);
  const losses = results.filter((result) => result <= 0);

  let highest = 0;
  let largestFall = 0;
  for (const total of totals) {
    highest = Math.max(highest, total);
    largestFall = Math.min(largestFall, total - highest);
  }

  const days = new Map<string, number>();
  trades.forEach(({ day }, index) => days.set(day, (days.get(day) ?? 0) + results[index]));
  const [worstDay, worst] = [...days].reduce(
    (least, each) => (each[1] < least[1] ? each : least),
    ["", Infinity],
  );

  return {
    trades: trades.length,
    before: cents(trades.reduce((sum, trade) => sum + beforeCosts(trade), 0)),
    gapCost: cents(trades.reduce((sum, trade) => sum + trade.gapCost[gap], 0)),
    fees: cents(trades.reduce((sum, trade) => sum + trade.fees, 0)),
    profit: totals[totals.length - 1],
    winRate: trades.length ? (gains.length / trades.length) * 100 : 0,
    averageGain: average(gains),
    averageLoss: average(losses),
    largestFall: cents(largestFall),
    worstDay: trades.length ? { day: worstDay, result: cents(worst) } : null,
    tooFew: trades.length < ENOUGH_TRADES,
  };
}
