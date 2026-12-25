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

/** Each run's total at the end of every day that any of them traded, starting from nothing. */
export function dailyTotals(runs: Trade[][], gap: Gap) {
  const days = [...new Set(runs.flatMap((trades) => trades.map(({ day }) => day)))].sort();
  const totals = runs.map((trades) => {
    const made = new Map<string, number>();
    for (const trade of trades) {
      made.set(trade.day, (made.get(trade.day) ?? 0) + afterCosts(trade, gap));
    }
    let total = 0;
    return [0, ...days.map((day) => (total = cents(total + (made.get(day) ?? 0))))];
  });
  return { days, totals };
}

/** How many of the best trades are taken away, to see how much rests on them. */
export const BEST = 5;

/** Whether a result came from many trades or only a few. Needs at least one trade. */
export function spreadOf(trades: Trade[], gap: Gap) {
  const results = trades.map((trade) => afterCosts(trade, gap));
  const best = [...results].sort((a, b) => b - a);
  let run = 0;
  let longest = 0;
  for (const result of results) {
    run = result > 0 ? 0 : run + 1;
    longest = Math.max(longest, run);
  }
  return {
    best: best[0],
    worst: best[best.length - 1],
    longestLosing: longest,
    /** Null when there's nothing left once they're gone. */
    withoutBest:
      best.length > BEST ? cents(best.slice(BEST).reduce((sum, each) => sum + each, 0)) : null,
  };
}
