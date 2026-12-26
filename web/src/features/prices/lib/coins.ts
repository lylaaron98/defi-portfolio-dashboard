/* Coins with a live price, in US dollars. Some US funds are called BTC and ETH, so these have longer names. */
export const COINS = ["BTC-USD", "ETH-USD"] as const;
export type Coin = (typeof COINS)[number];

export const COIN_NAMES: Record<Coin, string> = { "BTC-USD": "Bitcoin", "ETH-USD": "Ether" };

export const isCoin = (symbol: string): symbol is Coin => COINS.some((each) => each === symbol);
