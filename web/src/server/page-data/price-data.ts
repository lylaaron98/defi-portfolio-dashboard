import { NOTHING, type PriceDataReport, storedSchema } from "@/features/price-data/lib/stored";
import { problemSchema } from "@/features/prices/lib/chart-data";
import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { headers } from "next/headers";
import type { Sourced } from ".";
import { samplePriceData } from "./samples/price-data";

const SOURCE = "the prices stored for this computer";
const LONGEST_WAIT = 60_000;

/** What's stored for the owner's own computer. Samples anywhere else. */
export async function priceData(): Promise<Sourced<PriceDataReport>> {
  if (!realPricesAllowed({ headers: await headers() }) || (await refusal("owner"))) {
    return { source: null, data: samplePriceData() };
  }
  // From here a failure is shown as one. Samples never stand in for what's really stored.
  const failed = (problem: string) => ({ source: SOURCE, data: { ...NOTHING, problem } });
  try {
    const answer = await askEngine("/stored", AbortSignal.timeout(LONGEST_WAIT));
    const content: unknown = await answer.json();
    if (!answer.ok) return failed(problemSchema.parse(content).problem);
    const data = storedSchema.parse(content);
    if (data.coverage.length) return { source: SOURCE, data };
    return failed("No prices are stored yet. Run `make download` first.");
  } catch {
    return failed(
      "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
    );
  }
}
