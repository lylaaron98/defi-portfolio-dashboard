"use client";

import { Panel } from "@/components/page/panel";
import { amount, weekday } from "@/lib/format";
import { Button, SegmentedControl, TextInput } from "@mantine/core";
import {
  IconBrandBluesky,
  IconBuildingBank,
  IconNews,
  IconPlayerPause,
  IconPlayerPlay,
  IconSearch,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { howLongAgo } from "../lib/real-news";
import { apart, storiesIn, type Story } from "../lib/stories";
import type { Release } from "../lib/types";
import classes from "./news-page.module.css";

const FIRST = 30;
/** The words that mean new items are on their way. */
const MOVING = new Set(["Live", "Checking"]);

const NOTES = {
  computer: "New York time. No test uses news sites.",
  site: "New York time.",
};

const KINDS = [
  { value: "all", label: "All" },
  { value: "official", label: "Official" },
  { value: "site", label: "News sites" },
  { value: "social", label: "Bluesky" },
];

const EMPTY: Record<string, string> = {
  site: "No headlines from news sites here.",
  social: "No posts yet. Choose who to follow on Sources.",
};

const ICONS = { official: IconBuildingBank, site: IconNews, social: IconBrandBluesky };

interface FeedPanelProps {
  /** Newest first. */
  releases: Release[];
  /** When the page was made, in milliseconds since 1970. Samples have none, so they show no age. */
  now?: number;
  /** What's keeping it up to date, or null when nothing is. */
  live: string | null;
  /** The live site doesn't keep track of when it saw each one. */
  onSite: boolean;
  /** Posts are genuine, so they never show beside samples. */
  social: boolean;
}

/** Everything that has come out, in one list that grows at the top. */
export function FeedPanel({ releases, now, live, onSite, social }: FeedPanelProps) {
  const top = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState("all");
  const [asked, setAsked] = useState("");
  const [all, setAll] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reading, setReading] = useState(false);
  // What's on the page. New items wait while it's paused, or while someone is reading further down
  const [shown, setShown] = useState(releases);
  if (!paused && !reading && shown !== releases) setShown(releases);

  useEffect(() => {
    const look = () => setReading((top.current?.getBoundingClientRect().top ?? 0) < 0);
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, []);

  const stories = useMemo(() => storiesOf(shown, kind), [shown, kind]);
  const latest = useMemo(() => storiesOf(releases, kind), [releases, kind]);
  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = ({ lead, others }: Story) =>
    [lead, ...others].some(({ by = "", title, summary, publisher, topic = "" }) => {
      const text = `${title} ${summary} ${publisher} ${by} ${topic}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  // A repeat of something already here isn't new
  const before = new Set(stories.map(({ lead }) => lead.id));
  const waiting = latest.filter((story) => !before.has(story.lead.id) && wanted(story)).length;
  const found = stories.filter(wanted);
  const listed = all ? found : found.slice(0, FIRST);

  const showNew = () => {
    setShown(releases);
    if (reading) top.current?.scrollIntoView({ block: "start" });
  };

  return (
    <Panel
      note={onSite ? NOTES.site : NOTES.computer}
      title="Latest"
      tools={
        live ? (
          <div className={classes.live}>
            <span data-on={(!paused && MOVING.has(live)) || undefined}>
              {paused ? "Paused" : live}
            </span>
            <Button
              leftSection={
                paused ? (
                  <IconPlayerPlay aria-hidden size={16} />
                ) : (
                  <IconPlayerPause aria-hidden size={16} />
                )
              }
              onClick={() => setPaused(!paused)}
              radius="xl"
              size="xs"
              variant="light"
            >
              {paused ? "Carry on" : "Pause"}
            </Button>
          </div>
        ) : null
      }
    >
      <div className={classes.filters} ref={top}>
        <SegmentedControl
          aria-label="Where it’s from"
          data={social ? KINDS : KINDS.filter(({ value }) => value !== "social")}
          onChange={setKind}
          radius="xl"
          value={kind}
        />
        <TextInput
          aria-label="Search the feed"
          leftSection={<IconSearch aria-hidden size={16} />}
          onChange={({ currentTarget }) => setAsked(currentTarget.value)}
          placeholder="Search the feed"
          radius="xl"
          type="search"
          value={asked}
        />
      </div>
      <div className={classes.waiting} role="status">
        {waiting ? (
          <Button onClick={showNew} radius="xl">
            Show {amount(waiting)} new {waiting === 1 ? "item" : "items"}
          </Button>
        ) : words.length ? (
          <span className={classes.quiet}>
            {amount(found.length)} of {amount(stories.length)} items
          </span>
        ) : null}
      </div>
      {listed.length ? (
        <ul className={classes.releases}>
          {listed.map((story) => (
            <Item key={story.lead.id} now={now} story={story} />
          ))}
        </ul>
      ) : (
        <span className={classes.quiet}>
          {words.length
            ? "None of them mention that."
            : (EMPTY[kind] ?? "Nothing has come out yet.")}
        </span>
      )}
      {found.length > FIRST ? (
        <Button
          onClick={() => setAll(!all)}
          radius="xl"
          size="xs"
          style={{ alignSelf: "flex-start" }}
          variant="light"
        >
          {all ? `Show the first ${FIRST}` : `Show all ${amount(found.length)}`}
        </Button>
      ) : null}
    </Panel>
  );
}

const storiesOf = (releases: Release[], kind: string) =>
  storiesIn(kind === "all" ? releases : releases.filter((release) => release.kind === kind));

function Item({ story: { lead: release, others }, now }: { story: Story; now?: number }) {
  const { by, delay, kind, link, publisher, published, seen, summary, title, topic } = release;
  const official = kind === "official";
  const Icon = ICONS[kind];
  return (
    <li data-kind={kind}>
      <span className={classes.mark}>
        <Icon aria-hidden size={20} stroke={1.7} />
      </span>
      <div>
        <div className={classes.from}>
          <span>
            <b>{publisher}</b>
            {topic ?? by}
          </span>
          <span>
            {now && release.at ? howLongAgo(now - release.at, release.day) : weekday(release.day)}
          </span>
        </div>
        <h3>
          {link ? (
            <a href={link} rel="noreferrer" target="_blank">
              {title}
            </a>
          ) : (
            title
          )}
        </h3>
        {summary ? <p>{summary}</p> : null}
        <div className={classes.when}>
          {official ? <b>Straight from the source</b> : null}
          {kind === "social" ? <b>Not confirmed</b> : null}
          <span>
            Out {published}
            {seen ? ", " : ""}
          </span>
          {seen ? <span>seen {seen}</span> : null}
          {delay ? <span>({delay === "at once" ? delay : `${delay} later`})</span> : null}
        </div>
        {others.length ? <Others lead={release} others={others} /> : null}
      </div>
    </li>
  );
}

/** Who else has the story, and who had it first. */
function Others({ lead, others }: { lead: Release; others: Release[] }) {
  const [first] = others;
  const started = lead.at ?? 0;
  const early = (first.at ?? 0) < started;
  const rest = others.length - 1;
  return (
    <details className={classes.others}>
      <summary>
        Also from {first.publisher}
        {rest ? ` and ${amount(rest)} more` : ""}
        {early ? `, which had it ${apart(started, first.at ?? 0)}` : ""}
      </summary>
      <ul aria-label="The same story elsewhere">
        {others.map(({ at, id, kind, link, publisher, title }) => (
          <li key={id}>
            <a href={link} rel="noreferrer" target="_blank">
              {title}
            </a>
            <span className={classes.quiet}>
              {publisher}, {apart(started, at ?? 0)}
              {kind === "social" ? ". Not confirmed" : ""}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
