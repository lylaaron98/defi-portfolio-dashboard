import type { Side } from "@/features/dashboard/lib/navigation";

export const TOPICS = ["Fed", "Economy", "Filings"] as const;
export type Topic = (typeof TOPICS)[number];

/** What something on the calendar is about. */
export const DUE_TOPICS = ["Fed", "Economy", "Earnings", "Markets"] as const;
export type DueTopic = (typeof DUE_TOPICS)[number];

export interface Release {
  id: string;
  /** Straight from whoever it's about, a headline from a news site, or anyone's post. */
  kind: "official" | "site" | "social";
  /** Official releases have one. A site's headlines can be about anything. */
  topic?: Topic;
  title: string;
  summary: string;
  publisher: string;
  /** Where a post is from, when that isn't Bluesky. */
  app?: "telegram";
  /** The name a post's writer goes by, such as @example.com. */
  by?: string;
  /** When it came out, in milliseconds since 1970. Samples have none. */
  at?: number;
  day: string;
  /** New York time it was published. */
  published: string;
  /** When the app first saw it, where something keeps track. */
  seen?: string;
  /** The whole thing, on the publisher's own site. */
  link?: string;
  /** What a news outlet writes about, for a post from its own account. */
  desk?: "business" | "world" | "officials";
  /** An outlet's post that doesn't look like financial news. */
  general?: boolean;
  /** Which sides of the site it belongs on, or nothing when that isn't clear, so it shows on both. */
  sides?: Side[];
  /** The names and topics in its words that got it picked. They don't say it moved a price. */
  why?: string[];
  /** By someone this person follows. */
  followed?: boolean;
  /** Where a post itself is. */
  post?: string;
  /**
   * The page a post links to. It has no title when the post already says the same, and no site when a shortened
   * link hides it.
   */
  story?: { link: string; site?: string; title?: string };
  /** Addresses of the writer's picture and the post's own. */
  face?: string;
  picture?: string;
  /** The picture is the first moment of a video. */
  video?: boolean;
  /** How long after, when the app was checking at the time. */
  delay?: string;
}

export interface CalendarEvent {
  id: string;
  /** New York's day and time. Some things have only a day. */
  day: string;
  time: string | null;
  /** Says when, where there's no exact time. */
  when?: string;
  title: string;
  /** A company's name and the quarter it reports on. */
  about?: string;
  topic: DueTopic;
  /** How much prices usually move on it. Real timetables don't say. */
  weight?: "High" | "Medium" | "Low";
  previous?: string | null;
}

/** One publisher the collector checks. */
export interface Channel {
  name: string;
  /** New York time of the last check, or null before the first. */
  checked: string | null;
  problem: string | null;
  /** How soon its news usually arrives, or null until some has. */
  usual: string | null;
  slowest: string | null;
  items: number;
}

export interface Collector {
  running: boolean;
  /** `on`, `off`, or what's wrong. */
  alerts: string;
  channels: Channel[];
}

/** How reading the owner's Telegram groups is going. */
export interface Groups {
  state: "off" | "starting" | "on" | "problem";
  problem: string | null;
  names: string[];
  /** The ones that no longer let them in. */
  lost: string[];
}

/** One publisher the live site asks when the page is open. */
export interface Check {
  name: string;
  /** New York time of the last answer, or null without one. */
  checked: string | null;
  problem: string | null;
}

export interface News {
  /** The date the page was made for. */
  today: string;
  /** When the page was made, in milliseconds since 1970. Samples have none. */
  now?: number;
  releases: Release[];
  calendar: CalendarEvent[];
  /** Only with real news on the owner's computer. */
  collector?: Collector;
  /** Only with real news on the live site. */
  checks?: Check[];
  /** The owner's own chat groups. Only on their computer. */
  groups?: Groups;
  /** No news site is on, and the one looking can change that. */
  sitesOff?: boolean;
  /** Why real news can't be shown. Samples never stand in for it. */
  problem?: string;
}
