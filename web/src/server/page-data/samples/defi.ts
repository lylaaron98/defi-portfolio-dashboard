// SYNTHETIC: made-up loans, vaults and pools. No real service, pool or wallet is behind them
import { TOKENS } from "@/features/dashboard/lib/sample-wallet";
import type { Loan } from "@/features/loans/lib/loans";
import type { Pool } from "@/features/pools/lib/pools";
import type { Vault } from "@/features/vaults/lib/vaults";
import { cents } from "@/lib/format";
import { lastDays, seeded, wander } from "./made-up";

const priceOf = (token: string) => TOKENS[token].price;

export const sampleLoans = (): Loan[] => [
  {
    id: "eth-loan",
    market: "Sample lender A",
    security: { token: "ETH", amount: 4, price: priceOf("ETH"), rate: 1.8 },
    debt: { token: "USDC", amount: 3000, price: priceOf("USDC"), rate: 5.4 },
    limit: 0.825,
  },
  {
    id: "btc-loan",
    market: "Sample lender B",
    security: { token: "BTC", amount: 0.2, price: priceOf("BTC"), rate: 0.3 },
    debt: { token: "USDC", amount: 3600, price: priceOf("USDC"), rate: 4.9 },
    limit: 0.78,
  },
];

const DEPOSIT_DAYS = 180;

export function sampleVaults(): Vault[] {
  const deposit = (day: string, paid: number, worth: number, shift: number) => {
    // From what was paid to what it's worth, sometimes a little faster and sometimes slower
    const history = Array.from({ length: DEPOSIT_DAYS }, (_, index) => {
      const part = index / (DEPOSIT_DAYS - 1);
      return cents(paid + (worth - paid) * (part + 0.02 * Math.sin(part * Math.PI * 4 * shift)));
    });
    return { day, paid, worth, history };
  };
  const first = lastDays(DEPOSIT_DAYS)[0];
  return [
    {
      id: "lending",
      name: "Sample lending vault",
      token: "USDC",
      does: "Lends USDC to borrowers who leave more than they borrow.",
      risk: "Borrowers’ security could fall faster than it can be sold.",
      rate: 4.6,
      size: 48_200_000,
      wait: 0,
      deposit: deposit(first, 5000, 5112.4, 1),
    },
    {
      id: "staking",
      name: "Sample staking vault",
      token: "ETH",
      does: "Helps run the Ethereum network and collects its rewards.",
      risk: "ETH itself can fall, and rewards shrink if the operator makes mistakes.",
      rate: 3.1,
      size: 212_000_000,
      wait: 7,
      deposit: deposit(first, 2400, 2436.75, 2),
    },
    {
      id: "mixed",
      name: "Sample mixed vault",
      token: "USDC",
      does: "Moves USDC between several lenders, looking for the best rate.",
      risk: "It depends on every lender it uses, so one failure can hurt it.",
      rate: 7.9,
      size: 6_400_000,
      wait: 2,
      deposit: null,
    },
    {
      id: "covered",
      name: "Sample covered call vault",
      token: "BTC",
      does: "Holds BTC and sells calls on it for a weekly payment.",
      risk: "It misses most of a sharp rise, and still takes the falls.",
      rate: 11.2,
      size: 3_100_000,
      wait: 7,
      deposit: null,
    },
  ];
}

interface PoolPlan {
  id: string;
  tokens: [string, string];
  fee: number;
  size: number;
  volume: number;
  position: Pool["position"];
}

const POOLS: PoolPlan[] = [
  {
    id: "eth-usdc-30",
    tokens: ["ETH", "USDC"],
    fee: 0.3,
    size: 24_000_000,
    volume: 5_200_000,
    position: { day: "2025-11-10", paid: 4000, worth: 4123.6, fees: 187.25 },
  },
  {
    id: "eth-usdc-5",
    tokens: ["ETH", "USDC"],
    fee: 0.05,
    size: 9_500_000,
    volume: 11_800_000,
    position: null,
  },
  {
    id: "btc-usdc-30",
    tokens: ["BTC", "USDC"],
    fee: 0.3,
    size: 17_300_000,
    volume: 2_900_000,
    position: null,
  },
  {
    id: "btc-eth-30",
    tokens: ["BTC", "ETH"],
    fee: 0.3,
    size: 8_800_000,
    volume: 1_100_000,
    position: null,
  },
  {
    id: "sol-usdc-100",
    tokens: ["SOL", "USDC"],
    fee: 1,
    size: 1_900_000,
    volume: 240_000,
    position: null,
  },
];

const POOL_DAYS = 30;
/** One path for each coin, so every pool agrees on what a coin cost on a day. */
const PATHS: Record<string, number[]> = {
  BTC: wander(POOL_DAYS, 0.03, 0.05, 1),
  ETH: wander(POOL_DAYS, 0.05, 0.08, 2.2),
  SOL: wander(POOL_DAYS, 0.08, 0.03, 3.5),
  USDC: Array.from({ length: POOL_DAYS }, () => 1),
};

export function samplePools(): Pool[] {
  const dates = lastDays(POOL_DAYS);
  return POOLS.map(({ size, volume, ...pool }, index) => {
    const random = seeded(301 + index);
    const sizes = wander(POOL_DAYS, 0.02, 0.06, index);
    return {
      ...pool,
      exchange: "Sample exchange",
      days: dates.map((day, place) => {
        const [first, second] = pool.tokens.map((token) => priceOf(token) * PATHS[token][place]);
        return {
          day,
          price: first / second,
          volume: Math.round(volume * (0.55 + 0.9 * random())),
          size: Math.round(size * sizes[place]),
          dollars: [first, second],
        };
      }),
    };
  });
}
