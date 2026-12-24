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
}

export interface CalendarEvent {
  id: string;
  day: string;
  time: string;
  title: string;
  topic: Topic;
  /** How much prices usually move on it. */
  weight: "High" | "Medium" | "Low";
  previous: string | null;
}

export interface News {
  /** The date the page was made for. */
  today: string;
  releases: Release[];
  calendar: CalendarEvent[];
}
