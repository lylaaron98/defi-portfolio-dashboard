"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { z } from "zod";
import type { News } from "./types";

/** How often to look again. The live site asks each publisher less often than that. */
const EVERY = 15_000;
/** Longer than the server waits for the engine, so its own answer comes first. */
const LONGEST_WAIT = 25_000;

interface Shown {
  news: News;
  source: string | null;
}

// Only enough to tell it's news: this app's own server made it
const answerSchema = z.object({
  source: z.string().nullable(),
  data: z.custom<News>(
    (data) =>
      z.object({ releases: z.array(z.any()), calendar: z.array(z.any()) }).safeParse(data).success,
  ),
});

/**
 * The news the page opened with, and then whatever is new, while it's being looked at. It only asks for the
 * news: refreshing the page would also have every page in the menu fetched ahead again. Samples never change.
 * On the owner's computer the engine says when something is stored, so that shows without waiting for the next turn.
 */
export function useLatestNews(news: News, source: string | null) {
  const router = useRouter();
  const [opened, setOpened] = useState(news);
  const [shown, setShown] = useState<Shown>({ news, source });
  const [stuck, setStuck] = useState(false);
  // The server drew the page again, such as after a change of account
  if (opened !== news) {
    setOpened(news);
    setShown({ news, source });
  }
  const real = source !== null;
  const told = !!news.collector;

  useEffect(() => {
    if (!real) return;
    const over = new AbortController();
    let asking = false;
    let again = false;
    let failures = 0;

    const look = async () => {
      if (document.visibilityState !== "visible") return;
      // Something can be stored while an answer is on its way, and that answer might not have it
      if (asking) return void (again = true);
      asking = true;
      try {
        const answer = await fetch("/api/news", {
          signal: AbortSignal.any([over.signal, AbortSignal.timeout(LONGEST_WAIT)]),
        });
        // The page itself knows where to send someone who's signed out
        if (answer.status === 401) return router.refresh();
        if (!answer.ok) throw new Error("The site refused.");
        const { data, source: from } = answerSchema.parse(await answer.json());
        if (over.signal.aborted) return;
        failures = 0;
        setStuck(false);
        setShown({ news: data, source: from });
      } catch {
        // What's already there stays, and the page says it isn't being kept up to date
        if (!over.signal.aborted && ++failures > 1) setStuck(true);
      } finally {
        asking = false;
        if (again && !over.signal.aborted) {
          again = false;
          void look();
        }
      }
    };

    const timer = setInterval(look, EVERY);
    // Someone coming back to the page shouldn't have to wait for the next turn either
    document.addEventListener("visibilitychange", look);
    // It connects again by itself. Until then the turns above still find what's new
    const stream = told ? new EventSource("/api/news/live") : null;
    stream?.addEventListener("changed", look);
    return () => {
      over.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      stream?.close();
    };
  }, [real, told, router]);

  return { ...shown, stuck };
}
