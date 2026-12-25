import type { Holding } from "@/features/portfolio/lib/holdings";
import { CODES, type Currency } from "@/features/money/lib/currencies";
import { today } from "@/features/own-figures/lib/figures";
import type { Exchanges } from "./exchanges";

const known = (code: string): code is Currency => (CODES as string[]).includes(code);

/**
 * What exchanges hold, in the shape the one total adds up. An exchange that couldn't be read gives nothing
 * here, so whoever shows the total also has to say which ones those are.
 */
export const holdingsAt = ({ accounts }: Exchanges): Holding[] =>
  accounts.flatMap(({ name: account, held }) => {
    if (!held) return [];
    const shared = { account, asOf: today(new Date(held.at)), change: null, read: true };
    return [
      ...held.coins.map(({ name, amount, price }, index) => ({
        ...shared,
        id: `${account} coin ${index}`,
        name,
        place: "Coins" as const,
        detail: account,
        amount,
        price,
        currency: "USD" as const,
      })),
      ...held.cash.map(({ name, currency, amount }, index) => ({
        ...shared,
        id: `${account} cash ${index}`,
        name: name || `${currency} cash`,
        place: "Cash" as const,
        detail: known(currency) ? account : `${account}. ${currency} has no exchange rate here`,
        amount,
        // Money in a currency with no rate can't be counted, and is named rather than dropped
        price: known(currency) ? 1 : null,
        currency: known(currency) ? currency : ("USD" as const),
      })),
    ];
  });
