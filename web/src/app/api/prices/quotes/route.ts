import { refusal } from "@/server/accounts";
import { sitePrices } from "@/server/site-prices";
import { PriceProblem } from "@/server/site-prices/price-problem";

const answer = (content: object, status = 200) =>
  Response.json(content, { status, headers: { "Cache-Control": "no-store" } });

/** The latest prices on the live site, for the admin whose own source gives them. */
export async function GET(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  try {
    const prices = await sitePrices(request);
    if (!prices) return answer({ problem: "Live prices aren’t connected." }, 404);
    return answer({ quotes: await prices.quotes() });
  } catch (error) {
    const known = error instanceof PriceProblem;
    return answer({ problem: known ? error.message : "Prices can’t be read right now." }, 503);
  }
}
