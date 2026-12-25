import { refusal } from "@/server/accounts";
import { fromOwnSource } from "@/server/site-prices/answer";

/** The names of the admin's own watchlists, or what's in the one named. It never changes them. */
export async function GET(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  return fromOwnSource(request, async (prices, asked) => {
    const name = asked.get("name");
    if (name === null) return { names: await prices.watchlists() };
    return name && name.length <= 100 ? prices.watchlist(name) : null;
  });
}
