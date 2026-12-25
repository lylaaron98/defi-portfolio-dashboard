import { z } from "zod";

const moneySchema = z.object({ name: z.string(), currency: z.string(), amount: z.number() });

const heldSchema = z.object({
  at: z.string(),
  coins: z.array(
    z.object({
      name: z.string(),
      amount: z.number(),
      /** In US dollars. Null when the exchange gives none. Never shown as zero. */
      price: z.number().nullable(),
    }),
  ),
  cash: z.array(moneySchema),
  /** The exchange's own figure for each of its products. */
  split: z.array(moneySchema),
});

/** What the engine says the owner holds at each exchange that has a key. */
export const exchangesSchema = z.object({
  accounts: z.array(
    z.object({
      name: z.string(),
      /** Why there are no balances, or null when there are. */
      problem: z.string().nullable(),
      held: heldSchema.nullable(),
    }),
  ),
  /** Every exchange that can be added. */
  possible: z.array(z.string()),
});
export type Exchanges = z.infer<typeof exchangesSchema>;
export type ExchangeAccount = Exchanges["accounts"][number];
export type Held = z.infer<typeof heldSchema>;
