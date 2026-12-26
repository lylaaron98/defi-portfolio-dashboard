import { pricedSchema } from "@/features/prices/lib/chart-data";
import { MOST_CONTRACTS, MOST_FOLLOWED } from "@/features/prices/lib/shares";
import { refusal } from "@/server/accounts";
import { streamFromOwnSource } from "@/server/site-prices/answer";
import { z } from "zod";

/** The longest Vercel's free plan lets a connection last, in seconds. The page opens the next one first. */
export const maxDuration = 300;

const askedSchema = z.object({
  symbols: z.array(pricedSchema).min(1).max(MOST_FOLLOWED),
  contracts: z.array(z.string().regex(/^US\.[A-Z0-9.]{8,30}$/)).max(MOST_CONTRACTS),
});

/** Prices on the live site as they change, for the admin whose own source gives them. */
export async function GET(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  return streamFromOwnSource(request, (prices, query, signal) => {
    const list = (name: string) => [...new Set(query.get(name)?.split(",") ?? [])];
    const asked = askedSchema.safeParse({ symbols: list("symbols"), contracts: list("contracts") });
    return asked.success ? prices.follow(asked.data.symbols, asked.data.contracts, signal) : null;
  });
}
