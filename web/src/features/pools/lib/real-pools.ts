/** Checks what the engine sends about real pools. */
import { z } from "zod";

const moment = z.iso.datetime({ offset: true });

export const poolsSchema = z.object({
  credits: z.array(z.string()),
  pools: z.array(
    z.object({
      id: z.string(),
      tokens: z.tuple([z.string(), z.string()]),
      exchange: z.string(),
      type: z.string(),
      /** What a trader pays, in percent. */
      fee: z.number().min(0).max(100),
      /** The first and last minute with a trade. */
      first: moment,
      last: moment,
      /** Whole days in UTC, oldest first. */
      days: z
        .array(
          z.object({
            day: z.iso.date(),
            price: z.number().positive(),
            volume: z.number().min(0),
            trades: z.number().int().min(0),
          }),
        )
        .min(1),
    }),
  ),
});

export type RealPool = z.infer<typeof poolsSchema>["pools"][number];

export interface RealPools {
  /** Where they came from, or null if they couldn't be read. */
  source: string | null;
  pools: RealPool[];
  problem?: string;
}

/** How many days the stored prices run for, counting the first and the last. */
export const daysStored = ({ first, last }: Pick<RealPool, "first" | "last">) =>
  (Date.parse(last.slice(0, 10)) - Date.parse(first.slice(0, 10))) / 86_400_000 + 1;
