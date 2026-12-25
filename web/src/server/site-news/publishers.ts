/*
 * The publishers the live site reads, straight from their own free feeds. The engine has the same two,
 * and company filings, for the owner's computer: see `docs/news.md`.
 */
import type { CalendarEvent, Topic } from "@/features/news/lib/types";
import { readTimetable } from "./feed";

export interface Feed {
  address: string;
  topic: Topic;
  /** The official New York time, where the feed is stamped before the release is public. */
  out?: string;
}

export interface Publisher {
  name: string;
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
    asksForContact: false,
    fresh: MINUTE,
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
];
