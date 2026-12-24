// SYNTHETIC: every figure in this file is made up

export const TOKENS: Record<
  string,
  { color: string; price: number; change: number; sparkline: number[] }
> = {
  BTC: {
    color: "var(--app-btc)",
    price: 30742.7,
    change: 5.8,
    sparkline: [32, 28, 30, 26, 29, 34, 31, 35],
  },
  ETH: {
    color: "var(--app-eth)",
    price: 1889.01,
    change: 9.01,
    sparkline: [24, 18, 17, 16, 14, 15, 23, 20],
  },
  SOL: {
    color: "var(--app-sol)",
    price: 148.2,
    change: 2.15,
    sparkline: [15, 12, 14, 19, 24, 20, 21, 22],
  },
  USDC: {
    color: "var(--app-usdc)",
    price: 1,
    change: 0,
    sparkline: [10, 10, 10, 10, 10, 10, 10, 10],
  },
};

/** What one unit of each currency is worth in US dollars. */
export const CURRENCIES: Record<string, number> = { USD: 1, EUR: 1.1, USDC: 1 };

export const CASH = 100000.72;
export const FEE = 2.99;

export const CARDS = [
  {
    label: "Visa",
    holder: "Primary treasury",
    digits: "4541",
    gradient: "linear-gradient(135deg, #93877e, #f1ebe7)",
  },
  {
    label: "Visa",
    holder: "Operations reserve",
    digits: "1572",
    gradient: "linear-gradient(135deg, #c79b76, #f8e8d8)",
  },
  {
    label: "American Express",
    holder: "Marketing spend",
    digits: "1147",
    gradient: "linear-gradient(135deg, #bd8c83, #f4e0db)",
  },
  {
    label: "Discover",
    holder: "Discovery fund",
    digits: "5651",
    gradient: "linear-gradient(135deg, #94998a, #e8eae0)",
  },
];
