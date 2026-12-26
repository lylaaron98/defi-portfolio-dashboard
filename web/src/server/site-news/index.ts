/*
 * Genuine news on the live site. A publisher is only asked when someone opens the News page and the last
 * answer is old, so there's no database to keep awake and nothing to run in between. Answers are kept in
 * this server's memory, and never stored.
 */
import type { CalendarEvent, Check, News, Release } from "@/features/news/lib/types";
import { inNewYork, momentOf } from "@/features/news/lib/new-york";
import { readFeed } from "./feed";
import { newsSites } from "./news-sites";
import { type Feed, type Publisher, PUBLISHERS } from "./publishers";

const DAY = 86_400_000;
const RECENT = 45 * DAY;
const DUE_SOON = 100 * DAY;
const LONGEST_WAIT = 8_000;
const TRY_AGAIN = 60_000;
const AGENT = "personal-news-reader";
const ADDRESS = /^[\w.%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** The last good answer from one address, and when to ask again. */
interface Kept {
  text: string | null;
  checkedAt: number | null;
  problem: string | null;
  askAgainAt: number;
}
const kept = new Map<string, Kept>();
const asking = new Map<string, Promise<Kept>>();

/** Vercel sets this on everything it runs. Anywhere else keeps its samples, so tests never go online. */
export const siteNewsAllowed = () => Boolean(process.env.VERCEL);

/** The address the owner agreed to share, or null. It's never repeated in a message or a log. */
function contact(): string | null {
  const given = process.env.NEWS_CONTACT?.trim() ?? "";
  return ADDRESS.test(given) ? given : null;
}

async function ask(address: string, publisher: Publisher, fresh: number): Promise<Kept> {
  const before = kept.get(address);
  let answer: Kept;
  try {
    const response = await fetch(address, {
      cache: "no-store",
      // A redirect could send the contact address somewhere it wasn't meant for
      redirect: "error",
      headers: { "User-Agent": publisher.asksForContact ? `${AGENT} ${contact()}` : AGENT },
      signal: AbortSignal.timeout(LONGEST_WAIT),
    });
    if (!response.ok) throw new Refused(response.status);
    const now = Date.now();
    const text = (await response.text()).replace(/^\uFEFF/, "");
    answer = { text, checkedAt: now, problem: null, askAgainAt: now + fresh };
  } catch (error) {
    answer = {
      text: before?.text ?? null,
      checkedAt: before?.checkedAt ?? null,
      problem:
        error instanceof Refused
          ? `It answered with error ${error.status}.`
          : "It isn’t answering right now.",
      askAgainAt: Date.now() + TRY_AGAIN,
    };
  }
  kept.set(address, answer);
  return answer;
}

class Refused extends Error {
  constructor(readonly status: number) {
    super();
  }
}

/** What an address says now. Two visitors at once share one request. */
async function latest(address: string, publisher: Publisher, fresh = publisher.fresh) {
  const last = kept.get(address);
  if (last && Date.now() < last.askAgainAt) return last;
  const already = asking.get(address);
  if (already) return already;
  const request = ask(address, publisher, fresh).finally(() => asking.delete(address));
  asking.set(address, request);
  return request;
}

/** Turns an answer into what it says, or into a problem when it can't be read. */
function read<Item>(answer: Kept, how: (text: string) => Item[]) {
  if (answer.text === null) return { items: [], problem: answer.problem };
  try {
    return { items: how(answer.text), problem: answer.problem };
  } catch {
    return { items: [], problem: "It sent something that can’t be read." };
  }
}

type Dated = Release & { at: number };

const releasesIn =
  (feed: Feed, { name, kind, titleOnly }: Publisher) =>
  (text: string) =>
    readFeed(text, kind === "site").map((entry): Dated => {
      const stamped = inNewYork(entry.at);
      const early = feed.out !== undefined && stamped.time < feed.out;
      const at = early && feed.out ? momentOf(stamped.day, feed.out) : entry.at;
      return {
        id: `${name}/${entry.id}`,
        kind,
        topic: feed.topic,
        title: entry.title,
        summary: titleOnly || kind === "site" ? "" : entry.summary,
        publisher: name,
        link: entry.link,
        at,
        day: stamped.day,
        published: inNewYork(at).time,
      };
    });

interface Told {
  check: Check;
  releases: Dated[];
  due: CalendarEvent[];
}

async function askPublisher(publisher: Publisher): Promise<Told> {
  const { name, feeds, timetable } = publisher;
  if (publisher.asksForContact && !contact()) {
    return { check: { name, checked: null, problem: "Not set up yet" }, releases: [], due: [] };
  }
  const [answers, dates] = await Promise.all([
    Promise.all(feeds.map(({ address }) => latest(address, publisher))),
    timetable ? latest(timetable.address, publisher, DAY / 2) : null,
  ]);
  const found = answers.map((answer, at) => read(answer, releasesIn(feeds[at], publisher)));
  const due = timetable && dates ? read(dates, timetable.read) : null;
  const checks = answers.map(({ checkedAt }) => checkedAt);
  // The oldest, so the page never claims to be fresher than it is
  const oldest = checks.includes(null) ? null : Math.min(...checks.map(Number));
  return {
    check: {
      name,
      checked: oldest === null ? null : inNewYork(oldest).exact,
      problem: [...found, due].find((each) => each?.problem)?.problem ?? null,
    },
    releases: found.flatMap(({ items }) => items),
    due: publisher.due ?? due?.items ?? [],
  };
}

/** `admin` adds the news sites the owner turned on. */
export async function siteNews(admin: boolean): Promise<News> {
  const sites = admin ? newsSites() : [];
  const told = await Promise.all([...PUBLISHERS, ...sites].map(askPublisher));
  const now = Date.now();
  const today = inNewYork(now);
  const last = inNewYork(now + DUE_SOON).day;
  const moment = ({ day, time }: { day: string; time: string }) => `${day} ${time}`;
  return {
    today: today.day,
    now,
    sitesOff: admin && !sites.length,
    releases: told
      .flatMap(({ releases }) => releases)
      .filter(({ at }) => at > now - RECENT)
      .sort((a, b) => b.at - a.at),
    calendar: told
      .flatMap(({ due }) => due)
      .filter((event) => moment(event) > moment(today) && event.day <= last)
      .sort((a, b) => moment(a).localeCompare(moment(b))),
    checks: told.map(({ check }) => check),
  };
}
