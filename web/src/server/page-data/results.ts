import { problemSchema } from "@/features/prices/lib/chart-data";
import { listSchema, resultSchema, type SavedResults } from "@/features/testing/lib/saved-results";
import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { headers } from "next/headers";
import type { z } from "zod";

const LONGEST_WAIT = 30_000;

class Problem extends Error {}

async function ask<Content>(path: string, schema: z.ZodType<Content>): Promise<Content> {
  const answer = await askEngine(path, AbortSignal.timeout(LONGEST_WAIT));
  const content: unknown = await answer.json();
  if (!answer.ok) throw new Problem(problemSchema.parse(content).problem);
  return schema.parse(content);
}

/**
 * Results saved on the owner's own computer, with one of them open. Null anywhere else, where the
 * page has its samples.
 */
export async function results(asked?: number): Promise<SavedResults | null> {
  if (!realPricesAllowed({ headers: await headers() }) || (await refusal("owner"))) return null;
  // From here a failure is shown as one. Samples never stand in for real results.
  const found: SavedResults = { tests: [], open: null };
  try {
    found.tests = (await ask("/results", listSchema)).tests;
    const open = found.tests.find(({ number }) => number === asked) ?? found.tests[0];
    if (open) found.open = await ask(`/result?number=${open.number}`, resultSchema);
  } catch (error) {
    found.problem =
      error instanceof Problem
        ? error.message
        : "The engine isn’t answering. Stop the app, then start it again with `npm run local`.";
  }
  return found;
}
