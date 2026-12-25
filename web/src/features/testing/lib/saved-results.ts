/** Results the engine saved, as it sends them. Every total was worked out there. */
import { z } from "zod";
import { trustSchema } from "./trust";

const moment = z.iso.datetime({ offset: true });
const day = z.iso.date();
const gap = z.enum(["assumed", "narrow", "wide"]);

const outline = z.object({
  number: z.number(),
  madeAt: moment,
  rule: z.string(),
  version: z.string(),
  name: z.string(),
  options: z.boolean(),
  source: z.string(),
  simulator: z.string(),
  part: z.enum(["practice", "final"]),
  from: day,
  to: day,
  /** The dates that were kept for the final check when it ran. */
  final: z.object({ from: day, to: day }),
  /** One for shares. Options have the narrow gap, then the wide one. */
  runs: z
    .array(
      z.object({
        gap,
        profit: z.number().nullable(),
        trades: z.number(),
        tooFew: z.boolean(),
        winRate: z.number().nullable(),
        averageGain: z.number().nullable(),
        averageLoss: z.number().nullable(),
        largestFall: z.number(),
        worstDay: day,
        worstDayChange: z.number(),
        fees: z.number(),
        gapCost: z.number(),
      }),
    )
    .min(1),
  trust: trustSchema,
});

const leg = z.object({ at: moment, lastTrade: z.number(), price: z.number() });

export const listSchema = z.object({
  /** Tests in the same group were tested in the same way, so they can be compared. */
  tests: z.array(outline.extend({ group: z.number() })),
});

export const resultSchema = outline.extend({
  uses: z.object({ final: z.number(), byRule: z.number(), practice: z.number() }),
  /** Anything that no longer adds up, or a price that has changed since. */
  problems: z.array(z.string()),
  leftOut: z.array(z.object({ day, reason: z.string() })),
  details: z
    .array(
      z.object({
        gap,
        days: z.array(z.object({ day, total: z.number() })).min(1),
        stopped: z.number(),
        uncertain: z.array(z.string()),
        trades: z.array(
          z.object({
            name: z.string(),
            quantity: z.number(),
            bought: leg,
            end: leg.extend({ how: z.enum(["sold", "expired"]) }).nullable(),
            gapCost: z.number(),
            fees: z.number(),
            gain: z.number().nullable(),
          }),
        ),
        allTrades: z.number(),
      }),
    )
    .min(1),
});

export type SavedGap = z.infer<typeof gap>;
export type SavedTest = z.infer<typeof listSchema>["tests"][number];
export type SavedRun = SavedTest["runs"][number];
export type SavedResult = z.infer<typeof resultSchema>;
export type SavedTrade = SavedResult["details"][number]["trades"][number];

export interface SavedResults {
  tests: SavedTest[];
  /** The one that's open, with its trades. */
  open: SavedResult | null;
  /** Why the list or the open one can't be shown. */
  problem?: string;
}

export const GAP_NAMES: Record<SavedGap, string> = {
  assumed: "Assumed gap",
  narrow: "Narrow gap",
  wide: "Wide gap",
};

/** Tests that can be compared, together. The newest group comes first. */
export function grouped(tests: SavedTest[]): SavedTest[][] {
  const groups = new Map<number, SavedTest[]>();
  for (const test of tests) groups.set(test.group, [...(groups.get(test.group) ?? []), test]);
  return [...groups.values()];
}
