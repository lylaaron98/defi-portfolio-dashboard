/*
 * Past prices for whoever asks. The owner's computer has the stored ones, an admin who has connected a
 * source on the live site has that source's, and everyone else gets samples.
 */
import { isSample, type PriceSymbol, problemSchema } from "@/features/prices/lib/chart-data";
import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { sitePrices, type SitePrices } from "@/server/site-prices";
import { PriceProblem } from "@/server/site-prices/price-problem";
import type { ZodType } from "zod";

const NOT_KEPT = { "Cache-Control": "no-store" };

const problem = (text: string, status: number) =>
  Response.json({ problem: text }, { status, headers: NOT_KEPT });

export const noChart = () => problem("That chart doesn’t exist.", 400);

interface Ways<T> {
  sample: (symbol: PriceSymbol) => T;
  site: (prices: SitePrices) => Promise<T>;
  /** Where the engine has them, and what its answer looks like. */
  engine: { path: string; schema: ZodType<T> };
}

export async function pastPrices<T>(request: Request, symbol: string, ways: Ways<T>) {
  if (!realPricesAllowed(request) || (await refusal("owner"))) {
    // On the live site, an admin who has connected a source sees its prices
    try {
      const prices = await sitePrices(request);
      if (prices) return Response.json(await ways.site(prices), { headers: NOT_KEPT });
      if (!isSample(symbol)) return noChart();
      return Response.json(ways.sample(symbol), { headers: NOT_KEPT });
    } catch (error) {
      const known = error instanceof PriceProblem;
      return problem(known ? error.message : "Prices can’t be read right now.", 503);
    }
  }
  if (!isSample(symbol)) return noChart();
  // From here a failure is shown as one. Sample prices never stand in for real ones.
  try {
    const answer = await askEngine(ways.engine.path, request.signal);
    const content: unknown = await answer.json();
    if (!answer.ok) return problem(problemSchema.parse(content).problem, 503);
    return Response.json(ways.engine.schema.parse(content), { headers: NOT_KEPT });
  } catch {
    return problem(
      "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
      503,
    );
  }
}
