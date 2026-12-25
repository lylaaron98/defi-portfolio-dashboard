// SYNTHETIC: made-up test runs. Real trading rules and results never go in this repository
import { priceOption } from "@/features/options/lib/pricing";
import type { PriceSymbol } from "@/features/prices/lib/chart-data";
import { samplePrice, SESSION } from "@/features/prices/lib/sample-prices";
import type { RuleTest } from "@/features/testing/lib/types";
import { cents } from "@/lib/format";
import { seeded, tradingDays } from "./made-up";
import { RATE } from "./options";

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
      trades,
    };
  });
}
