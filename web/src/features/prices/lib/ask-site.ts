import type { z } from "zod";
import { problemSchema } from "./chart-data";

/** Gives the site's answer, or throws with its reason, which is worth showing. */
export async function askSite<Kind>(
  address: string,
  schema: z.ZodType<Kind>,
  signal: AbortSignal,
): Promise<Kind> {
  const answer = await fetch(address, { signal });
  const content: unknown = await answer.json();
  if (!answer.ok) throw new Error(problemSchema.parse(content).problem);
  return schema.parse(content);
}
