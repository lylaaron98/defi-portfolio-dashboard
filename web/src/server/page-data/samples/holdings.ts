// SYNTHETIC: made-up holdings, added up from the other samples so that every page agrees
import { CASH, TOKENS } from "@/features/dashboard/lib/sample-wallet";
import { loanAt } from "@/features/loans/lib/loans";
import { dayChange, type Holding, type Holdings, totalOf } from "@/features/portfolio/lib/holdings";
import { samplePrice, SESSION } from "@/features/prices/lib/sample-prices";
import { SYMBOLS } from "@/features/prices/lib/chart-data";
import { cents, fullDay } from "@/lib/format";
import { sampleLoans, samplePools, sampleVaults } from "./defi";
import { lastDays, wander } from "./made-up";
import { sampleOptions } from "./options";

/** The same coins as the Wallet page. */
const COINS = { ETH: 1.5, BTC: 0.3, USDC: 10_000 };
const NAMES: Record<string, string> = { ETH: "Ether", BTC: "Bitcoin", USDC: "Digital dollar" };
const SHARES = { QQQ: 120, SPY: 75 };

export function sampleHoldings(): Holdings {
  const [chain] = sampleOptions();
  const { contracts, date } = chain.expiries[2];
  const call = contracts.find(({ kind, strike }) => kind === "call" && strike >= chain.share)!;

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
      const [now, before] = [samplePrice(symbol, 0), samplePrice(symbol, -SESSION)];
      return {
        id: symbol,
        name: symbol,
        place: "Shares and options",
        detail: "Shares",
        amount: SHARES[symbol],
        price: now,
        change: (now / before - 1) * 100,
      };
    }),
    {
      id: "option",
      name: `${chain.symbol} ${call.strike} call`,
      place: "Shares and options",
      detail: `2 contracts, until ${fullDay(date)}`,
      amount: 200,
      price: cents((call.bid + call.ask) / 2),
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
    ...sampleLoans().map((loan): Holding => {
      const { secured, owed } = loanAt(loan);
      const now = cents(secured - owed);
      // Only the security changes price, so a day ago the loan was worth this
      const before = secured / (1 + TOKENS[loan.security.token].change / 100) - owed;
      return {
        id: loan.id,
        name: `${loan.security.token} loan`,
        place: "Loans",
        detail: "Security, less what’s owed",
        amount: 1,
        price: now,
        change: (now / before - 1) * 100,
      };
    }),
  ];

  const total = totalOf(holdings);
  const today = holdings.reduce((sum, holding) => sum + (dayChange(holding) ?? 0), 0);
  const parts = wander(366, 0.012, 0.09, 1.4);
  // Moved so that yesterday's total agrees with what changed today
  const move = total - today - total * parts[364];
  return {
    holdings,
    history: lastDays(366).map((day, index) => ({
      day,
      total: index === 365 ? total : cents(total * parts[index] + move),
    })),
  };
}
