"use client";

import { Panel } from "@/components/page/panel";
import type { Side } from "@/features/dashboard/lib/navigation";
import { openTab } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { amount } from "@/lib/format";
import { Button, Loader, SegmentedControl, Select, Switch, TextInput } from "@mantine/core";
import { IconArrowUp, IconPlayerPause, IconPlayerPlay, IconSearch } from "@tabler/icons-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Past } from "../lib/bluesky";
import { generalNews } from "../lib/outlets";
import { storiesIn, type Story } from "../lib/stories";
import type { Groups, Release } from "../lib/types";
import { type From, inView, isFrom, NOT_CONNECTED, telegramOff, type View } from "../lib/views";
import { Face, FeedItem } from "./feed-item";
import classes from "./feed.module.css";

/** How many show at first, and how many more each time someone nears the end. */
const STEP = 30;
/** How far below the screen the end can be when more is fetched, so it's there before it's needed. */
const AHEAD = "1200px";
const FACES = 3;
/** The words that mean new items are on their way. */
const MOVING = new Set(["Live", "Checking"]);
const NO_STORIES: Story[] = [];
const NOBODY: string[] = [];

const VIEWS: { value: View; label: string }[] = [
  { value: "all", label: "All" },
  { value: "business", label: "Business" },
  { value: "world", label: "World" },
  { value: "officials", label: "Policy" },
  { value: "official", label: "Official" },
  { value: "following", label: "Following" },
];
/** These only ever hold posts, which never show beside samples. */
const SOCIAL = new Set<View>(["world", "officials", "following"]);

const TITLES: Record<Side, string> = { crypto: "Crypto", stocks: "Stocks and options" };

const EMPTY: Partial<Record<View, string>> = {
  following: "No posts yet. Choose who to follow on Sources.",
};

const PLATFORMS: { value: From; label: string }[] = [
  { value: "bluesky", label: "Bluesky" },
  { value: "x", label: "X (not connected)" },
];

const inOrder = (names: string[]) => [...new Set(names)].sort((a, b) => a.localeCompare(b, "en"));

interface FeedPanelProps {
  /** Newest first. */
  releases: Release[];
  /** When the page was made, in milliseconds since 1970. Samples have none, so they show no age. */
  now?: number;
  /** What's keeping it up to date, or null when nothing is. */
  live: string | null;
  /** For going further back through the posts, or null beside samples. */
  past: Past | null;
  /** How many writers didn't answer, so their posts are missing. */
  silent?: number;
  /** Outlets' posts about anything else show too. */
  general?: boolean;
  /** Which side of the site this is, once that's known. */
  side?: Side | null;
  /** The owner's Telegram groups, on their computer. */
  groups?: Groups;
  /** The names of everyone whose posts are read, whether or not one is here yet. */
  names?: string[];
}

/** Everything that has come out, in one list that grows at the top, and at the end as someone reads. */
export function FeedPanel({
  releases,
  now,
  live,
  past,
  silent = 0,
  general = false,
  side = null,
  groups,
  names = NOBODY,
}: FeedPanelProps) {
  const top = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("all");
  const [from, setFrom] = useState<From | null>(null);
  const [asked, setAsked] = useState("");
  const [most, setMost] = useState(STEP);
  const [paused, setPaused] = useState(false);
  const [reading, setReading] = useState(false);
  const loadedTo = past?.loadedTo(view, from) ?? -Infinity;
  const allTo = past?.loadedTo("all") ?? -Infinity;
  // What was there when someone paused or scrolled down. New items wait, but older ones can still join the end
  const [held, setHeld] = useState({ releases, to: allTo });
  const holding = paused || reading;
  if (!holding && (held.releases !== releases || held.to !== allTo))
    setHeld({ releases, to: allTo });

  useEffect(() => {
    const look = () => setReading((top.current?.getBoundingClientRect().top ?? 0) < 0);
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, []);

  const latest = useMemo(
    () =>
      storiesIn(
        releases.filter(
          (release) =>
            inView(view, release) && isFrom(from, release) && (release.at ?? Infinity) >= loadedTo,
        ),
      ),
    [releases, view, from, loadedTo],
  );
  const stories = useMemo(() => {
    if (!holding || held.releases === releases) return latest;
    const there = new Set(held.releases.map(({ id }) => id));
    return storiesIn(
      releases.filter(
        (release) =>
          inView(view, release) &&
          isFrom(from, release) &&
          (release.at ?? Infinity) >= loadedTo &&
          (there.has(release.id) || (release.at ?? Infinity) <= held.to),
      ),
    );
  }, [holding, held, releases, latest, view, from, loadedTo]);

  const sites = useMemo(
    () =>
      inOrder([
        ...names,
        ...releases.filter(({ app }) => !app).map(({ publisher }) => publisher),
      ]).map((name) => ({ value: `site:${name}`, label: name })),
    [names, releases],
  );
  const chats = inOrder(groups?.names ?? NOBODY).map((name) => ({
    value: `group:${name}`,
    label: name,
  }));
  const telegram = {
    value: "telegram",
    label: !groups
      ? "Telegram (on your computer)"
      : groups.state === "off"
        ? "Telegram (not connected)"
        : "Telegram",
  };
  const off = from
    ? from === "telegram" || from.startsWith("group:")
      ? telegramOff(groups)
      : NOT_CONNECTED[from]
    : null;

  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = ({ lead, others }: Story) =>
    [lead, ...others].some(
      ({ by = "", title, summary, publisher, story, topic = "", why = [] }) => {
        const text =
          `${title} ${summary} ${publisher} ${by} ${topic} ${story?.title ?? ""} ${why.join(" ")}`.toLowerCase();
        return words.every((word) => text.includes(word));
      },
    );
  // A repeat of something already here isn't new
  const before = new Set(stories.map(({ lead }) => lead.id));
  const waiting =
    stories === latest
      ? NO_STORIES
      : latest.filter((story) => !before.has(story.lead.id) && wanted(story));
  const found = words.length ? stories.filter(wanted) : stories;
  const listed = found.slice(0, most);
  const hidden = found.length > listed.length;
  const further = loadedTo > -Infinity && !past?.full;

  const showNew = () => {
    setHeld({ releases, to: allTo });
    setMost(STEP);
    if (reading) top.current?.scrollIntoView({ block: "start" });
  };
  const change = (how: () => void) => {
    how();
    setMost(STEP);
  };
  const more = () => {
    if (hidden) setMost(most + STEP);
    else past?.older(view, from);
  };
  // A search that finds little would otherwise go back through everything by itself
  const byItself = hidden || (further && !past?.loading && !past?.failed && !words.length);
  const nearEnd = useEffectEvent(more);
  useEffect(() => {
    if (!byItself || !end.current || !("IntersectionObserver" in window)) return;
    const watcher = new IntersectionObserver(
      (seen) => {
        if (seen.some(({ isIntersecting }) => isIntersecting)) nearEnd();
      },
      { rootMargin: `0px 0px ${AHEAD}` },
    );
    watcher.observe(end.current);
    return () => watcher.disconnect();
    // Watching again after each step asks once more when the end is still in sight
  }, [byItself, most, loadedTo, view, from]);

  return (
    <Panel
      title={side ? TITLES[side] : "Latest"}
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
        <div className={classes.views}>
          <SegmentedControl
            aria-label="What to show"
            data={past ? VIEWS : VIEWS.filter(({ value }) => !SOCIAL.has(value))}
            onChange={(value) =>
              change(() => {
                setView(value as View);
                setFrom(null);
              })
            }
            radius="xl"
            value={view}
          />
        </div>
        <Select
          aria-label="One site or platform"
          clearable
          data={[
            ...(past ? [{ group: "Platforms", items: [...PLATFORMS, telegram] }] : []),
            ...(chats.length ? [{ group: "Your Telegram groups", items: chats }] : []),
            { group: "Sites", items: sites },
          ]}
          nothingFoundMessage="No site here by that name."
          onChange={(value) =>
            change(() => {
              setFrom(value as From | null);
              // One site can be in any view, so this looks through all of them
              setView("all");
            })
          }
          placeholder="Every site"
          radius="xl"
          searchable
          value={from}
        />
        <TextInput
          aria-label="Search the feed"
          leftSection={<IconSearch aria-hidden size={16} />}
          onChange={({ currentTarget }) => change(() => setAsked(currentTarget.value))}
          placeholder="Search the feed"
          radius="xl"
          type="search"
          value={asked}
        />
        {past ? (
          <Switch
            checked={!general}
            className={classes.only}
            label="Only financial news"
            onChange={({ currentTarget }) => change(() => generalNews.save(!currentTarget.checked))}
          />
        ) : null}
      </div>
      <div className={classes.waiting} role="status">
        {waiting.length ? (
          <Button
            leftSection={<IconArrowUp aria-hidden size={16} />}
            onClick={showNew}
            radius="xl"
            rightSection={<Faces stories={waiting} />}
          >
            Show {amount(waiting.length)} new {waiting.length === 1 ? "item" : "items"}
          </Button>
        ) : words.length ? (
          <span className={classes.quiet}>
            {amount(found.length)} of {amount(stories.length)} items
          </span>
        ) : null}
      </div>
      {off && listed.length ? <span className={classes.quiet}>{off}</span> : null}
      {listed.length ? (
        <ul className={classes.feed}>
          {listed.map((story) => (
            <FeedItem key={story.lead.id} now={now} story={story} />
          ))}
        </ul>
      ) : (
        <span className={classes.quiet}>
          {off
            ? off
            : words.length
              ? "None of them mention that."
              : (EMPTY[view] ??
                (past && !general ? "No financial news here yet." : "Nothing has come out yet."))}
        </span>
      )}
      <div className={classes.end} ref={end}>
        {hidden ? (
          <Button onClick={more} radius="xl" size="xs" variant="light">
            Show more
          </Button>
        ) : past?.loading ? (
          <span className={classes.quiet} role="status">
            <Loader size={16} /> Getting older posts
          </span>
        ) : past?.failed ? (
          <>
            <span role="alert">Older posts couldn’t be loaded.</span>
            <Button onClick={more} radius="xl" size="xs" variant="light">
              Try again
            </Button>
          </>
        ) : further ? (
          <Button onClick={more} radius="xl" size="xs" variant="light">
            {words.length ? "Search further back" : "Show older posts"}
          </Button>
        ) : listed.length ? (
          <span className={classes.quiet}>
            {past?.full && loadedTo > -Infinity
              ? "That’s as far back as this page goes."
              : "That’s everything."}
          </span>
        ) : null}
        {silent ? (
          <Button
            onClick={() => openTab(ROUTES.NEWS, "sources")}
            radius="xl"
            size="xs"
            variant="subtle"
          >
            {silent === 1 ? "1 account isn’t" : `${amount(silent)} accounts aren’t`} answering
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}

/** Who the first few waiting items are from. */
function Faces({ stories }: { stories: Story[] }) {
  const leads = new Map(stories.map(({ lead }) => [lead.publisher, lead]));
  return (
    <span className={classes.faces}>
      {[...leads.values()].slice(0, FACES).map((lead) => (
        <Face key={lead.id} release={lead} />
      ))}
    </span>
  );
}
