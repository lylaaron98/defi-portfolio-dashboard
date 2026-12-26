/*
 * The publishers the live site reads, straight from their own free feeds. The engine has the same,
 * and company filings, for the owner's computer: see `docs/news.md`.
 */
import type { CalendarEvent, Topic } from "@/features/news/lib/types";
import { readTimetable } from "./feed";

export interface Feed {
  address: string;
  topic?: Topic;
  /** The official New York time, where the feed is stamped before the release is public. */
  out?: string;
}

export interface Publisher {
  name: string;
  /** Leaves the summary out, where it only repeats a form of words. */
  titleOnly?: boolean;
  /** A news site gives a headline and a link only, and one odd story there doesn't hide the rest. */
  kind: "official" | "site";
  /** Asks programs for a contact email, so it's off without one. */
  asksForContact: boolean;
  /** How long an answer is used before asking again, in milliseconds. */
  fresh: number;
  feeds: Feed[];
  /** What's due, from a timetable to fetch or from dates kept here. */
  timetable?: { address: string; read: (text: string) => CalendarEvent[] };
  due?: CalendarEvent[];
}

const MINUTE = 60_000;

/** The same dates as the engine's `adapters/federal_reserve`, which says where they're from. */
export const DECISIONS = [
  "2027-01-27",
  "2027-03-17",
  "2027-04-28",
  "2027-06-09",
  "2027-07-28",
  "2027-09-15",
  "2027-11-17",
  "2028-01-26",
];

const RELEASES = [
  { feed: "cpi", title: "Consumer Price Index", out: "08:30" },
  { feed: "ppi", title: "Producer Price Index", out: "08:30" },
  { feed: "empsit", title: "Employment Situation", out: "08:30" },
  { feed: "jolts", title: "Job Openings and Labor Turnover Survey", out: "10:00" },
];

export const PUBLISHERS: Publisher[] = [
  {
    name: "Federal Reserve",
    kind: "official",
    asksForContact: false,
    fresh: MINUTE / 2,
    feeds: ["press_monetary", "speeches_and_testimony"].map((feed) => ({
      address: `https://www.federalreserve.gov/feeds/${feed}.xml`,
      topic: "Fed",
    })),
    due: DECISIONS.map((day) => ({
      id: `decision-${day}`,
      title: "Interest rate decision",
      topic: "Fed",
      day,
      time: "14:00",
    })),
  },
  {
    name: "Bureau of Labor Statistics",
    kind: "official",
    asksForContact: true,
    // It blocks programs that ask too often
    fresh: 5 * MINUTE,
    feeds: RELEASES.map(({ feed, out }) => ({
      address: `https://www.bls.gov/feed/${feed}.rss`,
      topic: "Economy",
      out,
    })),
    timetable: {
      address: "https://www.bls.gov/schedule/news_release/bls.ics",
      read: (text) =>
        readTimetable(text)
          .filter(({ title }) => RELEASES.some((release) => release.title === title))
          .map((due) => ({ ...due, id: `${due.title}-${due.day}`, topic: "Economy" })),
    },
  },
  {
    name: "European Central Bank",
    kind: "official",
    asksForContact: false,
    fresh: MINUTE / 2,
    feeds: [{ address: "https://www.ecb.europa.eu/rss/press.html" }],
  },
  // Its own pages say to keep an answer for 5 minutes
  ...[
    { name: "White House orders", page: "presidential-actions" },
    { name: "White House statements", page: "briefings-statements" },
  ].map(
    ({ name, page }): Publisher => ({
      name,
      kind: "official",
      titleOnly: true,
      asksForContact: false,
      fresh: 5 * MINUTE,
      feeds: [{ address: `https://www.whitehouse.gov/${page}/feed/` }],
    }),
  ),
];
