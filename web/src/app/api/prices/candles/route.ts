import { BASES, stretchSchema } from "@/features/prices/lib/candles";
import { symbolSchema } from "@/features/prices/lib/chart-data";
import { sampleCandles } from "@/features/prices/lib/sample-prices";
import { refusal } from "@/server/accounts";
import { noChart, pastPrices } from "@/server/past-prices";
import { z } from "zod";

const askedSchema = z.object({
  symbol: symbolSchema,
  size: z.enum(BASES),
  /** Seconds since 1970. Only what starts before it is given. */
  before: z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .optional(),
});

/** A stretch of candles for a chart that can be moved back in time. */
export async function GET(request: Request) {
  const refused = await refusal("markets");
  if (refused) return refused;
  const asked = askedSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!asked.success) return noChart();
  const { symbol, size, before } = asked.data;
  const until = before === undefined ? "" : `&before=${before}`;
  return pastPrices(request, symbol, {
    sample: (known) => sampleCandles(known, size, before),
    site: (prices) => prices.candles(symbol, size, before),
    engine: { path: `/candles?symbol=${symbol}&size=${size}${until}`, schema: stretchSchema },
  });
}
