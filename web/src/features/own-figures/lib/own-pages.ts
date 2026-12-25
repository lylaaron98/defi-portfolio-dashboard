import type { Holding } from "@/features/portfolio/lib/holdings";
import type { TestRun, Trade } from "@/features/testing/lib/types";
import { cents } from "@/lib/format";
import type { Figures, Kept } from "./figures";

/** A loan is what's owed, so it counts against the total. */
export const holdingsFrom = (own: Kept<"holdings">[]): Holding[] =>
  own.map(({ id, name, place, amount, price, currency, account, asOf, note }) => ({
    id,
    name,
    place,
    detail: [account, note].filter(Boolean).join(". ") || place,
    currency,
    account,
    asOf,
    amount: place === "Loans" ? -amount : amount,
    price,
    change: null,
  }));

/** What a holding has made since it was bought, in its own currency, or null when a price is missing. */
export const gainOn = ({ place, amount, price, paid }: Kept<"holdings">) =>
  place === "Loans" || price === null || paid === null ? null : cents((price - paid) * amount);

export const historyOf = ({ totals }: Figures) =>
  Object.entries(totals)
    .map(([day, amounts]) => ({ day, amounts }))
    .sort((a, b) => a.day.localeCompare(b.day));

const minutesOf = (time: string) => {
  if (!time) return null;
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute - (9 * 60 + 30);
};

const tradeFrom = (own: Kept<"trades">): Trade => ({
  id: own.id,
  day: own.day,
  boughtAt: minutesOf(own.boughtAt),
  soldAt: minutesOf(own.soldAt),
  name: own.name,
  bought: own.bought,
  sold: own.sold,
  shares: own.shares,
  // These prices are what was really paid in the simulation, so no gap is assumed on top
  gapCost: { narrow: 0, wide: 0 },
  fees: own.fees,
});

/** Every simulation with its trades. A trade can name one that has no details yet. */
export function runsFrom({ simulations, trades }: Figures): TestRun[] {
  const byName = new Map<string, Kept<"trades">[]>();
  for (const trade of trades) {
    const name = trade.simulation.toLowerCase();
    const others = byName.get(name);
    if (others) others.push(trade);
    else byName.set(name, [trade]);
  }
  const named = simulations.map((each) => ({ ...each, details: true }));
  for (const [name, [first]] of byName) {
    if (!named.some((each) => each.name.toLowerCase() === name)) {
      const { simulation } = first;
      named.push({
        id: `trades ${name}`,
        name: simulation,
        market: "",
        start: null,
        rule: "",
        details: false,
      });
    }
  }
  return named.map(({ id, name, market, start, rule, details }) => {
    const own = [...(byName.get(name.toLowerCase()) ?? [])].sort(
      (a, b) => a.day.localeCompare(b.day) || a.boughtAt.localeCompare(b.boughtAt),
    );
    return {
      id,
      rule: name,
      trades: own.map(tradeFrom),
      own: { market, start, about: rule, details },
    };
  });
}
