export const TOPICS = ["Fed", "Economy", "Filings"] as const;
export type Topic = (typeof TOPICS)[number];

export interface Release {
  id: string;
  topic: Topic;
  title: string;
  summary: string;
  publisher: string;
  day: string;
  /** New York time it was published, and when the app first saw it. */
  published: string;
  seen: string;
  /** The whole thing, on the publisher's own site. */
  link?: string;
  /** How long after, when the app was checking at the time. */
  delay?: string;
}

export interface CalendarEvent {
  id: string;
  day: string;
  time: string;
  title: string;
  topic: Topic;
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

export interface News {
  /** The date the page was made for. */
  today: string;
  releases: Release[];
  calendar: CalendarEvent[];
  /** Only with real news. */
  collector?: Collector;
  /** Why real news can't be shown. Samples never stand in for it. */
  problem?: string;
}
