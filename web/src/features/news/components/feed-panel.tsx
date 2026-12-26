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
import { useEffect, useRef, useState } from "react";
import { howLongAgo } from "../lib/real-news";
import type { Release } from "../lib/types";
import classes from "./news-page.module.css";

const FIRST = 30;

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

  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = (release: Release) => {
    if (kind !== "all" && release.kind !== kind) return false;
    const { by = "", title, summary, publisher, topic = "" } = release;
    const text = `${title} ${summary} ${publisher} ${by} ${topic}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const before = new Set(shown.map(({ id }) => id));
  const waiting = releases.filter((release) => !before.has(release.id) && wanted(release)).length;
  const found = shown.filter(wanted);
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
            <span data-on={!paused || undefined}>{paused ? "Paused" : live}</span>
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
            {amount(found.length)} of {amount(shown.length)} items
          </span>
        ) : null}
      </div>
      {listed.length ? (
        <ul className={classes.releases}>
          {listed.map((release) => (
            <Item key={release.id} now={now} release={release} />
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

function Item({ release, now }: { release: Release; now?: number }) {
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
      </div>
    </li>
  );
}
