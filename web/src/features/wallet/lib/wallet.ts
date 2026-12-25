import { z } from "zod";

/** What the engine says the owner's public addresses hold. */
export const walletSchema = z.object({
  /** False until there's a private folder to keep addresses in. */
  ready: z.boolean(),
  wallets: z.array(z.object({ name: z.string(), address: z.string(), value: z.number() })),
  /** Null when there's no address to look up. */
  holdings: z
    .object({
      source: z.string(),
      pricesFrom: z.string(),
      block: z.number(),
      at: z.string(),
      /** Every coin that was looked for, held or not. */
      lookedFor: z.array(z.string()),
      coins: z.array(
        z.object({
          name: z.string(),
          /** The token's contract, or null for ETH itself. */
          address: z.string().nullable(),
          amount: z.number(),
          /** Null when it has no price that can be trusted. Never shown as zero. */
          price: z.number().nullable(),
          value: z.number().nullable(),
        }),
      ),
    })
    .nullable(),
});
export type Wallet = z.infer<typeof walletSchema>;
export type Holdings = NonNullable<Wallet["holdings"]>;

export const newAddressSchema = z.object({ name: z.string(), address: z.string() });
export const addressSchema = z.object({ address: z.string() });

/** 64 letters and digits are a private key, and 12 or more words a recovery phrase. */
export const looksSecret = (text: string) =>
  /^(0x)?[0-9a-f]{64}$/i.test(text.trim()) || text.trim().split(/\s+/).length >= 12;

export const SECRET_WARNING =
  "That looks like a private key or recovery phrase, so it wasn’t sent or saved. Never enter one here. Only the public address is needed.";
