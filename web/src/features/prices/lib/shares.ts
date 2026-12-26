import { z } from "zod";
import { symbolSchema } from "./chart-data";

/** A US share or fund someone can look up. */
export const shareSchema = z.object({ symbol: symbolSchema, name: z.string() });
export type Share = z.infer<typeof shareSchema>;

export const watchlistSchema = z.object({
  shares: z.array(shareSchema),
  /** How many others it holds that can't be shown here, such as crypto or another country's shares. */
  others: z.number(),
});
export type Watchlist = z.infer<typeof watchlistSchema>;

/** The most live prices to ask for at once. */
export const MOST_QUOTES = 200;
/** The most to follow on one connection. The bar, a page and the monitors share one. */
export const MOST_FOLLOWED = 300;
/** The most option contracts beside them. */
export const MOST_CONTRACTS = 60;
