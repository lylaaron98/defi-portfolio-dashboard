"use client";

/*
 * What the owner's broker charges for an option order. Kept in this browser alone, like their other
 * figures, because which broker they use is private.
 */
import { kept } from "@/lib/kept";
import { z } from "zod";

const charge = z.number().min(0).max(1000);
const feesSchema = z.object({
  /** For each contract, and the least for one order. */
  commission: charge,
  commissionLeast: charge,
  platform: charge,
  platformLeast: charge,
  /** Exchange and clearing fees for each contract, with any tax already in them. */
  other: charge,
  /** Tax on the commission and platform fee, where 9 is 9%. */
  tax: z.number().min(0).max(100),
});
export type Fees = z.infer<typeof feesSchema>;

export const NO_FEES: Fees = {
  commission: 0,
  commissionLeast: 0,
  platform: 0,
  platformLeast: 0,
  other: 0,
  tax: 0,
};

const store = kept<Fees | null>("option-fees", feesSchema.nullable(), null);

/** Null until some are added. */
export const useFees = store.use;
export const saveFees = store.save;

/** One order's fees, rounded up to a cent as the engine does. */
export function orderFee(fees: Fees, contracts: number) {
  if (!contracts) return 0;
  const taxed =
    Math.max(fees.commission * contracts, fees.commissionLeast) +
    Math.max(fees.platform * contracts, fees.platformLeast);
  const whole = taxed * (1 + fees.tax / 100) + fees.other * contracts;
  // The small step back keeps a sum such as 1.1 × 3 from being rounded up by a stray digit
  return Math.ceil(whole * 100 - 1e-6) / 100;
}
