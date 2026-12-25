import {
  chartSchema,
  isSample,
  problemSchema,
  RANGES,
  symbolSchema,
} from "@/features/prices/lib/chart-data";
import { samplePrices } from "@/features/prices/lib/sample-prices";
import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { sitePrices } from "@/server/site-prices";
import { PriceProblem } from "@/server/site-prices/price-problem";
import { z } from "zod";

const askedSchema = z.object({ symbol: symbolSchema, range: z.enum(RANGES) });
const NO_CHART = "That chart doesn’t exist.";
const NOT_KEPT = { "Cache-Control": "no-store" };

const problem = (text: string, status: number) =>
  Response.json({ problem: text }, { status, headers: NOT_KEPT });

export async function GET(request: Request) {
  const refused = await refusal("markets");
  if (refused) return refused;
  const asked = askedSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!asked.success) return problem(NO_CHART, 400);
  const { symbol, range } = asked.data;

  if (!realPricesAllowed(request) || (await refusal("owner"))) {
    // On the live site, an admin who has connected a source sees its prices
    try {
      const prices = await sitePrices(request);
      if (prices) {
        return Response.json(await prices.chart(symbol, range), { headers: NOT_KEPT });
      }
      if (!isSample(symbol)) return problem(NO_CHART, 400);
      return Response.json(samplePrices(symbol, range), { headers: NOT_KEPT });
    } catch (error) {
      const known = error instanceof PriceProblem;
      return problem(known ? error.message : "Prices can’t be read right now.", 503);
    }
  }
  if (!isSample(symbol)) return problem(NO_CHART, 400);
  // From here a failure is shown as one. Sample prices never stand in for real ones.
  try {
    const answer = await askEngine(`/chart?symbol=${symbol}&range=${range}`, request.signal);
    const content: unknown = await answer.json();
    if (!answer.ok) return problem(problemSchema.parse(content).problem, 503);
    return Response.json(chartSchema.parse(content), { headers: NOT_KEPT });
  } catch {
    return problem(
      "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
      503,
    );
  }
}
