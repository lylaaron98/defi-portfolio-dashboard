import { symbolSchema } from "@/features/prices/lib/chart-data";
import { z } from "zod";

const contractSchema = z.object({
  id: z.string(),
  kind: z.enum(["call", "put"]),
  strike: z.number(),
  /** Null when nobody is offering a price. */
  bid: z.number().nullable(),
  ask: z.number().nullable(),
  volatility: z.number().nullable(),
  /** Contracts traded that day. */
  volume: z.number().nullable(),
  /** Contracts still open. */
  open: z.number().nullable(),
});
export type Contract = z.infer<typeof contractSchema>;

/** A contract with what the estimates need. */
export type Priced = Contract & { ask: number; volatility: number };

const expiryDateSchema = z.object({ date: z.string(), days: z.number() });
export type ExpiryDate = z.infer<typeof expiryDateSchema>;

const expirySchema = expiryDateSchema.extend({ contracts: z.array(contractSchema) });
export type Expiry = z.infer<typeof expirySchema>;

/** What every contract on a share has in common. */
export interface Underlying {
  symbol: string;
  share: number;
  rate: number;
}

export interface OptionChain extends Underlying {
  /** The date the prices are from. */
  day: string;
  expiries: (ExpiryDate & { contracts: (Priced & { bid: number })[] })[];
}

/** Real prices, one expiry at a time. */
export const liveChainSchema = z.object({
  source: z.string(),
  symbol: symbolSchema,
  share: z.number(),
  /** When the share last traded, in seconds since 1970. */
  at: z.number(),
  rate: z.number(),
  expiries: z.array(expiryDateSchema),
  expiry: expirySchema,
});
export type LiveChain = z.infer<typeof liveChainSchema>;
