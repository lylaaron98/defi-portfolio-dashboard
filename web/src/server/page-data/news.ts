import { problemSchema } from "@/features/prices/lib/chart-data";
import { newsSchema, realNews } from "@/features/news/lib/real-news";
import type { News } from "@/features/news/lib/types";
import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { headers } from "next/headers";
import type { Sourced } from ".";
import { sampleNews } from "./samples/news";

const SOURCE = "each publisher’s own feed";
const LONGEST_WAIT = 20_000;

/** Real news on the owner's own computer, because it shows which companies they follow. */
export async function news(): Promise<Sourced<News>> {
  if (!realPricesAllowed({ headers: await headers() }) || (await refusal("owner"))) {
    return { source: null, data: sampleNews() };
  }
  // From here a failure is shown as one. Samples never stand in for real news.
  const now = new Date();
  const failed = (problem: string) => ({
    source: SOURCE,
    data: { today: now.toISOString().slice(0, 10), releases: [], calendar: [], problem },
  });
  try {
    const answer = await askEngine("/news", AbortSignal.timeout(LONGEST_WAIT));
    const content: unknown = await answer.json();
    if (!answer.ok) return failed(problemSchema.parse(content).problem);
    return { source: SOURCE, data: realNews(newsSchema.parse(content), now) };
  } catch {
    return failed(
      "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
    );
  }
}
