// SYNTHETIC: made-up holdings, added up from the other samples so that every page agrees
import { CASH, TOKENS } from "@/features/dashboard/lib/sample-wallet";
import { priceOption, RATE } from "@/features/options/lib/pricing";
import type { Figures } from "@/features/own-figures/lib/figures";
import { dayChange, type Holding, type Holdings, totalOf } from "@/features/portfolio/lib/holdings";
import type { SharePrices } from "@/features/portfolio/lib/share-prices";
import { samplePrice, SESSION } from "@/features/prices/lib/sample-prices";
import { SYMBOLS } from "@/features/prices/lib/chart-data";
import { cents, fullDay } from "@/lib/format";
import { sampleLoans, samplePools, sampleVaults } from "./defi";
import { lastDays, TODAY, wander } from "./made-up";
import { sampleOptions } from "./options";

/** The same coins as the Wallet page. */
const COINS = { ETH: 1.5, BTC: 0.3, USDC: 10_000 };
const NAMES: Record<string, string> = { ETH: "Ether", BTC: "Bitcoin", USDC: "Digital dollar" };
const DAY = 86_400_000;
const SHARES = { QQQ: 120, SPY: 75 };

/** A made-up call on QQQ, near the money at the price its shares are shown at. */
function sampleCall(share: number | undefined, today: string) {
  if (share === undefined) {
    const [chain] = sampleOptions();
    const { contracts, date } = chain.expiries[2];
    const call = contracts.find(({ kind, strike }) => kind === "call" && strike >= chain.share)!;
    return { strike: call.strike, date, price: cents((call.bid + call.ask) / 2) };
  }
  // The first Friday at least six weeks away
  const soonest = Date.parse(today) + 42 * DAY;
  const wait = (12 - new Date(soonest).getUTCDay()) % 7;
  const strike = Math.ceil(share / 5) * 5;
  const days = 42 + wait;
  const { value } = priceOption({
    kind: "call",
    share,
    strike,
    days,
    volatility: 0.18,
    rate: RATE,
  });
  return {
    strike,
    date: new Date(soonest + wait * DAY).toISOString().slice(0, 10),
    price: cents(value),
  };
}

/** With genuine share prices it's made for `today`, so that the two belong together. */
export function sampleHoldings(shares: SharePrices | null = null, today = TODAY): Holdings {
  const call = sampleCall(shares?.prices.QQQ.now, today);

  const holdings: Holding[] = [
    {
      id: "cash",
      name: "US dollars",
      place: "Cash",
      detail: "Cash account",
      amount: CASH,
      price: 1,
      change: 0,
    },
    ...Object.entries(COINS).map(
      ([token, amount]): Holding => ({
        id: token,
        name: token,
        place: "Coins",
        detail: NAMES[token],
        amount,
        price: TOKENS[token].price,
        change: TOKENS[token].change,
      }),
    ),
    {
      id: "unknown",
      name: "SAMPLE",
      place: "Coins",
      detail: "A token nobody prices",
      amount: 2500,
      price: null,
      change: null,
    },
    ...SYMBOLS.map((symbol): Holding => {
      const { now, before } = shares?.prices[symbol] ?? {
        now: samplePrice(symbol, 0),
        before: samplePrice(symbol, -SESSION),
      };
      return {
        id: symbol,
        name: symbol,
        place: "Shares and options",
        detail: "Shares",
        amount: SHARES[symbol],
        price: now,
        change: before ? (now / before - 1) * 100 : null,
      };
    }),
    {
      id: "option",
      name: `QQQ ${call.strike} call`,
      place: "Shares and options",
      detail: `2 contracts, until ${fullDay(call.date)}`,
      amount: 200,
      price: call.price,
      change: 3.4,
    },
    ...sampleVaults().flatMap(({ id, name, token, deposit }): Holding[] =>
      deposit
        ? [
            {
              id,
              name,
              place: "Vaults",
              detail: `Deposit in ${token}`,
              amount: 1,
              price: deposit.worth,
              change: 0.01,
            },
          ]
        : [],
    ),
    ...samplePools().flatMap(({ id, tokens, position }): Holding[] =>
      position
        ? [
            {
              id,
              name: `${tokens.join(" / ")} pool`,
              place: "Pools",
              detail: "With the fees it has earned",
              amount: 1,
              price: position.worth,
              change: 4.2,
            },
          ]
        : [],
    ),
    // What was handed over still counts as held, and what's owed comes off
    ...sampleLoans().flatMap(({ id, security, debt }): Holding[] => [
      {
        id,
        name: `${security.token} put up for a loan`,
        place: "Coins",
        detail: "The lender holds it as security",
        amount: security.amount,
        price: security.price,
        change: TOKENS[security.token].change,
      },
      {
        id: `${id}-owed`,
        name: `${debt.token} owed`,
        place: "Loans",
        detail: `Borrowed against ${security.token}`,
        amount: -debt.amount,
        price: debt.price,
        change: 0,
      },
    ]),
  ];

  const total = totalOf(holdings);
  const moved = holdings.reduce((sum, holding) => sum + (dayChange(holding) ?? 0), 0);
  const parts = wander(366, 0.012, 0.09, 1.4);
  // Moved so that yesterday's total agrees with what changed today
  const move = total - moved - total * parts[364];
  return {
    holdings,
    history: lastDays(366, today).map((day, index) => ({
      day,
      total: index === 365 ? total : cents(total * parts[index] + move),
    })),
  };
}

/** The same holdings as a book of figures, which is what the demo account starts from. */
export function demoStart({ holdings, history }: Holdings): Figures {
  return {
    holdings: holdings.map(({ id, name, place, detail, amount, price }) => ({
      id,
      name,
      place,
      amount: Math.abs(amount),
      price,
      paid: null,
      note: detail,
    })),
    simulations: [],
    trades: [],
    totals: Object.fromEntries(history.map(({ day, total }) => [day, total])),
  };
}
