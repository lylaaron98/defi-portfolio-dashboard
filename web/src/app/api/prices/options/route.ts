import { symbolSchema } from "@/features/prices/lib/chart-data";
import { refusal } from "@/server/accounts";
import { fromOwnSource } from "@/server/site-prices/answer";
import { z } from "zod";

const askedSchema = z.object({ symbol: symbolSchema, date: z.iso.date().optional() });

/** One expiry's calls and puts, with their latest prices. */
export async function GET(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  return fromOwnSource(request, async (prices, asked) => {
    const wanted = askedSchema.safeParse(Object.fromEntries(asked));
    return wanted.success ? prices.options(wanted.data.symbol, wanted.data.date) : null;
  });
}
