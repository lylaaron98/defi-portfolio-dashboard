/*
 * Trades made of several options, and sometimes the share itself. Each part is bought at the ask or
 * sold at the bid, so the gap is already in every answer. All amounts are for one share.
 */
import { below, type OptionKind, priceOption, worthAtExpiry } from "./pricing";
import type { Contract } from "./types";

interface Part {
  what: OptionKind | "share";
  side: "buy" | "sell";
  /** Which of the strikes picked it uses. */
  strike?: number;
}

export interface Strategy {
  id: string;
  name: string;
  /** What has to happen for it to gain, and its catch. */
  about: string;
  /** What each strike is for, lowest first. */
  strikes: string[];
  /** Where each strike starts, as a part of the way from the middle strike to the furthest one. */
  start: number[];
  parts: Part[];
}

export const STRATEGIES: Strategy[] = [
  {
    id: "call-spread",
    name: "Call spread",
    about:
      "Gains when the share rises, up to the strike you sell. Costs less than a call alone, but the gain is capped.",
    strikes: ["Buy a call at", "Sell a call at"],
    start: [0, 0.5],
    parts: [
      { what: "call", side: "buy", strike: 0 },
      { what: "call", side: "sell", strike: 1 },
    ],
  },
  {
    id: "put-spread",
    name: "Put spread",
    about:
      "Gains when the share falls, down to the strike you sell. Costs less than a put alone, but the gain is capped.",
    strikes: ["Sell a put at", "Buy a put at"],
    start: [-0.5, 0],
    parts: [
      { what: "put", side: "sell", strike: 0 },
      { what: "put", side: "buy", strike: 1 },
    ],
  },
  {
    id: "straddle",
    name: "Straddle",
    about:
      "Gains on a big move either way. If the share stays near the strike, you lose most of it.",
    strikes: ["Buy a call and a put at"],
    start: [0],
    parts: [
      { what: "call", side: "buy", strike: 0 },
      { what: "put", side: "buy", strike: 0 },
    ],
  },
  {
    id: "strangle",
    name: "Strangle",
    about: "Like a straddle but cheaper, so the share has to move further before it gains.",
    strikes: ["Buy a put at", "Buy a call at"],
    start: [-0.4, 0.4],
    parts: [
      { what: "put", side: "buy", strike: 0 },
      { what: "call", side: "buy", strike: 1 },
    ],
  },
  {
    id: "iron-condor",
    name: "Iron condor",
    about:
      "Pays you at the start, and you keep it if the share stays between the two strikes you sell. A big move either way loses more than you were paid.",
    strikes: ["Buy a put at", "Sell a put at", "Sell a call at", "Buy a call at"],
    start: [-0.8, -0.4, 0.4, 0.8],
    parts: [
      { what: "put", side: "buy", strike: 0 },
      { what: "put", side: "sell", strike: 1 },
      { what: "call", side: "sell", strike: 2 },
      { what: "call", side: "buy", strike: 3 },
    ],
  },
  {
    id: "covered-call",
    name: "Covered call",
    about:
      "You own the shares and are paid to give up gains above the strike. You still lose if the share falls.",
    strikes: ["Sell a call at"],
    start: [0.5],
    parts: [
      { what: "share", side: "buy" },
      { what: "call", side: "sell", strike: 0 },
    ],
  },
  {
    id: "protective-put",
    name: "Protective put",
    about:
      "You own the shares and pay for a floor under them. It costs you if the share doesn’t fall.",
    strikes: ["Buy a put at"],
    start: [-0.4],
    parts: [
      { what: "share", side: "buy" },
      { what: "put", side: "buy", strike: 0 },
    ],
  },
];

/** The strikes a trade can use: those with every option it needs. */
export function strikesFor({ parts }: Strategy, contracts: Contract[]) {
  const kinds = new Set(parts.flatMap(({ what }) => (what === "share" ? [] : [what])));
  const all = [...new Set(contracts.map(({ strike }) => strike))].sort((a, b) => a - b);
  return all.filter((strike) =>
    [...kinds].every((kind) =>
      contracts.some((each) => each.kind === kind && each.strike === strike),
    ),
  );
}

/** Where a trade starts, spread around the share price. Null when there are too few strikes. */
export function startingStrikes({ start }: Strategy, strikes: number[], share: number) {
  if (strikes.length < start.length) return null;
  const middle = strikes.reduce(
    (best, strike, index) =>
      Math.abs(strike - share) < Math.abs(strikes[best] - share) ? index : best,
    0,
  );
  const places = start.map((part) =>
    Math.round(middle + part * (part < 0 ? middle : strikes.length - 1 - middle)),
  );
  // Close strikes can round to the same place, so each is pushed past the one before it
  places.forEach((place, index) => {
    if (index && place <= places[index - 1]) places[index] = places[index - 1] + 1;
  });
  const over = places[places.length - 1] - (strikes.length - 1);
  if (over > 0) {
    for (let index = places.length - 1, most = strikes.length - 1; index >= 0; index--, most--) {
      places[index] = Math.min(places[index], most);
    }
  }
  return places.map((place) => strikes[place]);
}

export interface Leg {
  what: OptionKind | "share";
  /** 1 when it's bought and -1 when it's sold. */
  sign: 1 | -1;
  strike: number;
  /** Paid or received for one share. */
  price: number;
  /** What buying and selling it straight away would lose. Null for the share, or without both prices. */
  gap: number | null;
  volatility: number | null;
}

/** The parts with their prices, or the first option that can't be traded right now. */
export function legsOf(
  { parts }: Strategy,
  strikes: number[],
  contracts: Contract[],
  share: number,
): { legs: Leg[] } | { missing: Contract; side: Part["side"] } | null {
  const legs: Leg[] = [];
  for (const { what, side, strike: place } of parts) {
    const sign = side === "buy" ? 1 : -1;
    if (what === "share") {
      legs.push({ what, sign, strike: 0, price: share, gap: null, volatility: null });
      continue;
    }
    const strike = strikes[place!];
    const found = contracts.find((each) => each.kind === what && each.strike === strike);
    if (!found) return null;
    const { bid, ask, volatility } = found;
    const price = side === "buy" ? ask : bid;
    if (price === null) return { missing: found, side };
    const gap = bid !== null && ask !== null ? ask - bid : null;
    legs.push({ what, sign, strike, price, gap, volatility });
  }
  return { legs };
}

/** What it takes to start. Below zero means you're paid. */
export const startCost = (legs: Leg[]) => legs.reduce((sum, leg) => sum + leg.sign * leg.price, 0);

const legWorth = ({ what, strike }: Leg, share: number) =>
  what === "share" ? share : worthAtExpiry(what, share, strike);

/** Profit when it expires with the share at this price. `fees` are for one share. */
export const profitAtExpiry = (legs: Leg[], share: number, fees = 0) =>
  legs.reduce((sum, leg) => sum + leg.sign * (legWorth(leg, share) - leg.price), 0) - fees;

/** The same with days still to go, by the usual formula. Null when a price has no volatility. */
export function profitBefore(legs: Leg[], share: number, days: number, rate: number, fees = 0) {
  let sum = -fees;
  for (const leg of legs) {
    const { what, sign, strike, price, volatility } = leg;
    if (what === "share") sum += sign * (share - price);
    else if (volatility === null) return null;
    else {
      const { value } = priceOption({ kind: what, share, strike, days, volatility, rate });
      sum += sign * (value - price);
    }
  }
  return sum;
}

export interface Outcomes {
  /** Null when there's no limit. */
  most: number | null;
  least: number | null;
  /** Share prices where it neither gains nor loses, lowest first. */
  evens: number[];
}

/** Rounding in the prices can leave a zero slightly off. */
const NOTHING = 1e-9;

/**
 * The most it can make and lose, and where it breaks even. The profit is a line that only bends at
 * the strikes, so those, zero and the slope past the last strike say everything.
 */
export function outcomes(legs: Leg[], fees = 0): Outcomes {
  const bends = [...new Set([0, ...legs.map(({ strike }) => strike)])].sort((a, b) => a - b);
  const values = bends.map((share) => profitAtExpiry(legs, share, fees));
  const slope = legs.reduce((sum, { what, sign }) => sum + (what === "put" ? 0 : sign), 0);
  const evens: number[] = [];
  const add = (share: number) => {
    if (!evens.some((each) => Math.abs(each - share) < 1e-6)) evens.push(share);
  };
  bends.forEach((share, index) => {
    const [value, next] = [values[index], values[index + 1]];
    if (next === undefined) {
      if (slope && value / slope < -NOTHING) add(share - value / slope);
    } else if (value * next < 0) {
      add(share + ((bends[index + 1] - share) * value) / (value - next));
    }
    // A touch counts when the line goes on to somewhere else
    if (Math.abs(value) <= NOTHING && share > 0) add(share);
  });
  return {
    most: slope > 0 ? null : Math.max(...values),
    least: slope < 0 ? null : Math.min(...values),
    evens: evens.sort((a, b) => a - b),
  };
}

export interface Movement {
  share: number;
  days: number;
  /** Expected movement over a year, where 0.2 is 20%. */
  volatility: number;
  rate: number;
}

/** The chance of the share ending below a price, going by what options cost. */
export function chanceBelow(price: number, { share, days, volatility, rate }: Movement) {
  if (price <= 0) return 0;
  const years = days / 365;
  if (years <= 0) return share < price ? 1 : 0;
  const spread = volatility * Math.sqrt(years);
  return below((Math.log(price / share) - (rate - volatility ** 2 / 2) * years) / spread);
}

/** The chance of any profit at all when it expires. */
export function chanceOfProfit(legs: Leg[], movement: Movement, fees = 0) {
  const { evens } = outcomes(legs, fees);
  const edges = [0, ...evens, Infinity];
  return edges.slice(1).reduce((sum, to, index) => {
    const from = edges[index];
    const inside = to === Infinity ? from * 1.5 + 1 : (from + to) / 2;
    if (profitAtExpiry(legs, inside, fees) <= NOTHING) return sum;
    const upTo = to === Infinity ? 1 : chanceBelow(to, movement);
    return sum + upTo - chanceBelow(from, movement);
  }, 0);
}

/** How far the share usually moves by a date: about two times in three it ends inside this. */
export const usualRange = ({ share, days, volatility }: Omit<Movement, "rate">) =>
  share * volatility * Math.sqrt(days / 365);

/** The volatility at the strike nearest the share price, averaged over its call and put. */
export function middleVolatility(contracts: Contract[], share: number) {
  const known = contracts.filter((each) => each.volatility !== null);
  if (!known.length) return null;
  const away = Math.min(...known.map(({ strike }) => Math.abs(strike - share)));
  const near = known.filter(({ strike }) => Math.abs(strike - share) === away);
  return near.reduce((sum, { volatility }) => sum + volatility!, 0) / near.length;
}
