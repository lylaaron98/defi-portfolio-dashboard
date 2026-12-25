// SYNTHETIC: made-up test runs. Real trading rules and results never go in this repository
import { priceOption, RATE } from "@/features/options/lib/pricing";
import type { PriceSymbol } from "@/features/prices/lib/chart-data";
import { samplePrice, SESSION } from "@/features/prices/lib/sample-prices";
import { afterCosts, summarise } from "@/features/testing/lib/results";
import type { Trust } from "@/features/testing/lib/trust";
import type { RuleTest } from "@/features/testing/lib/types";
import { cents } from "@/lib/format";
import { seeded, tradingDays } from "./made-up";

type Trade = RuleTest["trades"][number];

const DAYS = tradingDays(252);
/** The most recent quarter is kept apart, so no sample trade falls in it. */
const KEPT_APART = 63;

interface Plan {
  id: string;
  rule: string;
  version: number;
  symbol: PriceSymbol;
  kind: RuleTest["kind"];
  trades: number;
  seed: number;
  /** Out of ten trades, how many get the better of two made-up tries, or the worse if below 0. */
  luck: number;
  uses: number;
  /** Made-up counts. `best` is how lucky the best of that many tries is, in standard deviations. */
  tried: { tries: number; byRule: number; separate: number; best: number };
}

const PLANS: Plan[] = [
  {
    id: "a3-spy",
    rule: "Sample rule A",
    version: 3,
    symbol: "SPY",
    kind: "shares",
    trades: 142,
    seed: 11,
    luck: 4,
    uses: 1,
    tried: { tries: 14, byRule: 3, separate: 9.2, best: 1.5 },
  },
  {
    id: "a3-qqq",
    rule: "Sample rule A",
    version: 3,
    symbol: "QQQ",
    kind: "shares",
    trades: 128,
    seed: 29,
    luck: -5,
    uses: 0,
    tried: { tries: 5, byRule: 3, separate: 3.8, best: 1.02 },
  },
  {
    id: "b1-qqq",
    rule: "Sample rule B",
    version: 1,
    symbol: "QQQ",
    kind: "options",
    trades: 86,
    seed: 47,
    luck: 6,
    uses: 0,
    tried: { tries: 1, byRule: 1, separate: 1, best: 0 },
  },
  {
    id: "c2-spy",
    rule: "Sample rule C",
    version: 2,
    symbol: "SPY",
    kind: "shares",
    trades: 19,
    seed: 5,
    luck: 7,
    uses: 0,
    tried: { tries: 14, byRule: 2, separate: 9.2, best: 1.5 },
  },
];

function trade(plan: Plan, dayIndex: number, number: number, random: () => number): Trade {
  const { symbol, kind } = plan;
  const start = (dayIndex - DAYS.length) * SESSION;
  const boughtAt = 5 + Math.floor(random() * 240);
  const soldAt = boughtAt + 15 + Math.floor(random() * 110);
  const share = {
    in: samplePrice(symbol, start + boughtAt),
    out: samplePrice(symbol, start + soldAt),
  };
  const common = { id: `${plan.id}-${number}`, day: DAYS[dayIndex], boughtAt, soldAt };

  if (kind === "shares") {
    const shares = 200;
    return {
      ...common,
      name: symbol,
      bought: share.in,
      sold: share.out,
      shares,
      gapCost: { narrow: cents(shares * 0.01), wide: cents(shares * 0.03) },
      fees: 2,
    };
  }
  const strike = Math.round(share.in);
  const worth = (price: number, minutes: number) =>
    cents(
      priceOption({
        kind: "call",
        share: price,
        strike,
        days: 7 - minutes / 1440,
        volatility: 0.18,
        rate: RATE,
      }).value,
    );
  const shares = 500;
  return {
    ...common,
    name: `${symbol} ${strike} call`,
    bought: worth(share.in, 0),
    sold: worth(share.out, soldAt - boughtAt),
    shares,
    gapCost: { narrow: cents(shares * 0.02), wide: cents(shares * 0.08) },
    fees: 6.5,
  };
}

/** The engine's sums in `trust.py`, but as if the daily results were normally distributed. */
function trust({ tried: { best, ...counts } }: Plan, trades: Trade[], days: string[]): Trust {
  const gaps = (["narrow", "wide"] as const).map((gap) => {
    const { profit, tooFew } = summarise(trades, gap);
    const made = new Map(days.map((day) => [day, 0]));
    for (const each of trades) {
      made.set(each.day, (made.get(each.day) ?? 0) + afterCosts(each, gap));
    }
    const middle = profit / days.length;
    const swing = Math.sqrt([...made.values()].reduce((sum, day) => sum + (day - middle) ** 2, 0));
    const alone = 1.645 * swing;
    return { profit, tooFew, bar: { luck: best * swing, alone, needed: alone + best * swing } };
  });
  const verdict = gaps.some(({ tooFew }) => tooFew)
    ? "too little"
    : gaps.some(({ profit }) => profit <= 0)
      ? "lost"
      : gaps.some(({ profit, bar }) => profit < bar.needed)
        ? "not enough"
        : "practice";
  return {
    ...counts,
    verdict,
    days: days.length,
    bars: gaps.map(({ tooFew, bar }) => (tooFew ? null : bar)),
  };
}

export function sampleRuns(): RuleTest[] {
  const usable = DAYS.length - KEPT_APART;
  return PLANS.map((plan) => {
    const random = seeded(plan.seed);
    const trades = Array.from({ length: plan.trades }, (_, number) => {
      // The first day can't be replayed, so nothing trades on it
      const dayIndex = 1 + Math.floor(((number + random() * 0.9) / plan.trades) * (usable - 1));
      const tries = [trade(plan, dayIndex, number, random), trade(plan, dayIndex, number, random)];
      const gain = ({ sold, bought }: Trade) => sold - bought;
      const chosen = random() * 10 < Math.abs(plan.luck);
      const better = (gain(tries[1]) - gain(tries[0])) * plan.luck > 0;
      return chosen && better ? tries[1] : tries[0];
    });
    trades.sort((a, b) => a.day.localeCompare(b.day) || a.boughtAt - b.boughtAt);
    return {
      id: plan.id,
      rule: plan.rule,
      version: plan.version,
      symbol: plan.symbol,
      kind: plan.kind,
      prices: "Made-up minute prices",
      simulator: "None. These trades are made up",
      from: DAYS[1],
      to: DAYS[usable - 1],
      finalCheck: { from: DAYS[usable], to: DAYS[DAYS.length - 1], uses: plan.uses },
      trust: trust(plan, trades, DAYS.slice(1, usable)),
      trades,
    };
  });
}
