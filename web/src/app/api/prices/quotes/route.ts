import { symbolSchema } from "@/features/prices/lib/chart-data";
import { MOST_QUOTES } from "@/features/prices/lib/shares";
import { refusal } from "@/server/accounts";
import { fromOwnSource } from "@/server/site-prices/answer";
import { z } from "zod";

const symbolsSchema = z.array(symbolSchema).min(1).max(MOST_QUOTES);

/** The latest prices on the live site, for the admin whose own source gives them. */
export async function GET(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  return fromOwnSource(request, async (prices, asked) => {
    const symbols = symbolsSchema.safeParse(asked.get("symbols")?.split(","));
    return symbols.success ? { quotes: await prices.quotes([...new Set(symbols.data)]) } : null;
  });
}
