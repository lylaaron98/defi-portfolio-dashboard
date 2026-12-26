import { chartSchema, RANGES, symbolSchema } from "@/features/prices/lib/chart-data";
import { samplePrices } from "@/features/prices/lib/sample-prices";
import { refusal } from "@/server/accounts";
import { noChart, pastPrices } from "@/server/past-prices";
import { z } from "zod";

const askedSchema = z.object({ symbol: symbolSchema, range: z.enum(RANGES) });

export async function GET(request: Request) {
  const refused = await refusal("markets");
  if (refused) return refused;
  const asked = askedSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!asked.success) return noChart();
  const { symbol, range } = asked.data;
  return pastPrices(request, symbol, {
    sample: (known) => samplePrices(known, range),
    site: (prices) => prices.chart(symbol, range),
    engine: { path: `/chart?symbol=${symbol}&range=${range}`, schema: chartSchema },
  });
}
