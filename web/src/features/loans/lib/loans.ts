import { cents } from "@/lib/format";

export interface Loan {
  id: string;
  market: string;
  /** What was handed over as security. */
  security: { token: string; amount: number; price: number; rate: number };
  debt: { token: string; amount: number; price: number; rate: number };
  /** The share of the security's value that the debt can reach before it's sold off. */
  limit: number;
}

/** Where a loan stands if the security's price changes by `change` percent. */
export function loanAt({ security, debt, limit }: Loan, change = 0) {
  const secured = cents(security.amount * security.price * (1 + change / 100));
  const owed = cents(debt.amount * debt.price);
  return {
    secured,
    owed,
    /** Below 1, the security can be sold off. */
    health: owed ? (secured * limit) / owed : Infinity,
    /** The price of the security at which that happens. */
    soldAt: owed / (security.amount * limit),
    /** What a year costs at today's rates, less what the security earns. */
    yearlyCost: cents((owed * debt.rate - secured * security.rate) / 100),
  };
}

/** How far the security's price can fall, in percent, before it can be sold off. */
export const roomToFall = (loan: Loan) => (1 - loanAt(loan).soldAt / loan.security.price) * 100;
