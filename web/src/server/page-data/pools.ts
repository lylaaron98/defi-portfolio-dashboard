import { poolsSchema, type RealPools } from "@/features/pools/lib/real-pools";
import { problemSchema } from "@/features/prices/lib/chart-data";
import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { headers } from "next/headers";

const LONGEST_WAIT = 20_000;

/** Pools stored on the owner's own computer. Null anywhere else, where the page has its samples. */
export async function realPools(): Promise<RealPools | null> {
  if (!realPricesAllowed({ headers: await headers() }) || (await refusal("owner"))) return null;
  // From here a failure is shown as one. Samples never stand in for real prices.
  const failed = (problem: string) => ({ source: null, pools: [], problem });
  try {
    const answer = await askEngine("/pools", AbortSignal.timeout(LONGEST_WAIT));
    const content: unknown = await answer.json();
    if (!answer.ok) return failed(problemSchema.parse(content).problem);
    const { credits, pools } = poolsSchema.parse(content);
    return { source: credits.join(", and "), pools };
  } catch {
    return failed(
      "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
    );
  }
}
