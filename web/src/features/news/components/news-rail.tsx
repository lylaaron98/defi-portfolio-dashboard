"use client";

import { Panel } from "@/components/page/panel";
import { openTab } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { amount, weekday } from "@/lib/format";
import { Button } from "@mantine/core";
import { useState } from "react";
import { areaOf } from "../lib/areas";
import { byDay } from "../lib/calendar";
import { type FrontPage, isImportant, outletsOf } from "../lib/front-page";
import { storiesIn } from "../lib/stories";
import type { CalendarEvent, Release } from "../lib/types";
import { useEarnings } from "../lib/use-earnings";
import { Headline } from "./front-page";
import classes from "./news-rail.module.css";
import { ShareTags } from "./share-tags";

const DUE = 6;
/** Many companies can report on one day, and the calendar has them all. */
const COMPANIES_A_DAY = 2;
const WEEK = 7 * 86_400_000;

interface TimelineProps {
  releases: Release[];
  today: string;
  /** How many show. */
  most: number;
}

/** Every item as it comes, on a line through the day. */
export function Timeline({ releases, today, most }: TimelineProps) {
  const [important, setImportant] = useState(false);
  // Enough to choose from, without going through thousands for a handful
  const stories = storiesIn(releases.slice(0, 400));
  const shown = (important ? stories.filter(isImportant) : stories).slice(0, most);
  return (
    <Panel
      note="New York time."
      title="24/7"
      tools={
        <Button
          aria-pressed={important}
          onClick={() => setImportant(!important)}
          radius="xl"
          size="xs"
          variant={important ? "filled" : "light"}
        >
          Important only
        </Button>
      }
    >
      {shown.length ? (
        <ol aria-label="24/7" className={classes.line}>
          {shown.map((story) => {
            const { day, id, kind, published, publisher, why } = story.lead;
            return (
              <li
                data-area={areaOf(story.lead)}
                data-important={isImportant(story) || undefined}
                key={id}
              >
                <time>
                  {published}
                  {day === today ? null : <small>{weekday(day)}</small>}
                </time>
                <div>
                  <p>
                    <Headline release={story.lead} />
                  </p>
                  <small>
                    {publisher}
                    {kind === "social" ? " · Not confirmed" : ""}
                  </small>
                  <ShareTags why={why} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <span className={classes.quiet}>
          {important ? "Nothing important yet." : "Nothing has come out yet."}
        </span>
      )}
    </Panel>
  );
}

/** The stories most outlets have. When none is in two places, the names and topics that came up most. */
export function MostReported({
  page: { reported, mentioned },
  onAsk,
}: {
  page: FrontPage;
  onAsk: (words: string) => void;
}) {
  if (!reported.length && !mentioned.length) return null;
  return (
    <Panel
      note={
        reported.length
          ? "By how many outlets have the story."
          : "Names and topics in the last day’s news. Pick one to see it."
      }
      order={2}
      title={reported.length ? "Most reported" : "Most mentioned"}
    >
      <ol className={classes.ranks}>
        {reported.length
          ? reported.map((story) => (
              <li key={story.lead.id}>
                <div>
                  <Headline release={story.lead} />
                  <small>
                    {amount(outletsOf(story))} outlets
                    {story.lead.kind === "social" ? ". Not confirmed" : ""}
                  </small>
                </div>
              </li>
            ))
          : mentioned.map(({ name, count }) => (
              <li key={name}>
                <button onClick={() => onAsk(name)} type="button">
                  {name}
                  <small>{amount(count)} stories</small>
                </button>
              </li>
            ))}
      </ol>
    </Panel>
  );
}

/** What's next, with no day filled by company results alone. */
function nextDue(events: CalendarEvent[], today: string) {
  const companies = new Map<string, number>();
  return events
    .filter(({ day }) => day >= today)
    .sort(byDay)
    .flatMap((event) => {
      if (event.topic !== "Earnings") return [event];
      const count = (companies.get(event.day) ?? 0) + 1;
      companies.set(event.day, count);
      return count > COMPANIES_A_DAY ? [] : [event];
    })
    .slice(0, DUE);
}

const MONTHS = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

interface ComingUpProps {
  events: CalendarEvent[];
  today: string;
  /** Company results can be asked for too. */
  connected: boolean;
}

export function ComingUp({ events, today, connected }: ComingUpProps) {
  const month = today.slice(0, 7);
  const soon = new Date(Date.parse(today) + WEEK).toISOString().slice(0, 7);
  const now = useEarnings(month, connected);
  // Near the end of a month, next week is in the next one
  const next = useEarnings(soon, connected && soon !== month);
  const due = nextDue([...events, ...now.events, ...(soon === month ? [] : next.events)], today);
  return (
    <Panel
      note="New York time."
      order={3}
      title="Coming up"
      tools={
        <Button
          onClick={() => openTab(ROUTES.NEWS, "calendar")}
          radius="xl"
          size="xs"
          variant="light"
        >
          See the calendar
        </Button>
      }
    >
      {due.length ? (
        <ul aria-label="Coming releases" className={classes.due}>
          {due.map(({ about, day, id, time, title, topic, when }) => (
            <li data-topic={topic} key={id}>
              <span aria-hidden className={classes.date}>
                <b>{Number(day.slice(8))}</b>
                {MONTHS.format(Date.parse(day))}
              </span>
              <div>
                <b>{title}</b>
                {about ? <small>{about}</small> : null}
                <small>{[weekday(day), time ?? when].filter(Boolean).join(", ")}</small>
              </div>
              <span className={classes.topic}>{topic}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className={classes.quiet}>Nothing due.</span>
      )}
    </Panel>
  );
}
