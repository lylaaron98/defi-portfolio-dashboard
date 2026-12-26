import { contractPriceSchema } from "@/features/options/lib/types";
import { z } from "zod";
import { type Quote, quoteSchema } from "./chart-data";
import { isCoin } from "./coins";

/** What changed on a connection that sends prices. */
export const newsSchema = z.object({
  quotes: z.array(quoteSchema),
  contracts: z.array(contractPriceSchema),
});
export type News = z.infer<typeof newsSchema>;

/**
 * The newer price of the two, by its own time. A new connection, and asking for prices, can both start from
 * an older one than the page already has.
 */
export function newest(known: Quote | undefined, next: Quote): Quote {
  if (!known?.lastAt || !next.lastAt) return next;
  if (next.lastAt < known.lastAt) {
    const { last, lastAt, before } = known;
    return { ...next, last, lastAt, before };
  }
  // A coin's last close is only known once it's pushed
  return isCoin(next.symbol) ? { ...next, before: next.before ?? known.before } : next;
}
