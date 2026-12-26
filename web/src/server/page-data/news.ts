import { reaches } from "@/features/accounts/lib/access";
import { problemSchema } from "@/features/prices/lib/chart-data";
import { newsSchema, realNews } from "@/features/news/lib/real-news";
import type { News } from "@/features/news/lib/types";
import { refusal, visitor } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";
import { comingUp } from "@/server/calendar/known-dates";
import { siteNews, siteNewsAllowed } from "@/server/site-news";
import { headers } from "next/headers";
import type { Sourced } from ".";
import { sampleNews } from "./samples/news";

const SOURCE = "each publisher’s own feed";
const LONGEST_WAIT = 20_000;

/**
 * News sites let people read their headlines, not pass them on. So on the live site only an admin who's
 * signed in gets them, and nobody does when sign-in is off.
 */
async function isAdmin() {
  const { state, account } = await visitor();
  return state === "in" && reaches(account, "owner");
}

/**
 * On the owner's own computer, everything the engine collects, which shows the companies they follow. On
 * the live site, official news for everyone who can sign in, and news sites for an admin.
 */
export async function news(): Promise<Sourced<News>> {
  if (!realPricesAllowed({ headers: await headers() }) || (await refusal("owner"))) {
    if (siteNewsAllowed()) return { source: SOURCE, data: await siteNews(await isAdmin()) };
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
    const data = realNews(newsSchema.parse(content), now);
    return {
      source: SOURCE,
      data: { ...data, calendar: comingUp(data.calendar, now.getTime()) },
    };
  } catch {
    return failed(
      "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
    );
  }
}
