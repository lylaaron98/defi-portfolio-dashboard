"use client";

import type { Side } from "@/features/dashboard/lib/navigation";
import { useAskedPrices } from "@/features/prices/hooks/use-asked-prices";
import { useWatchlist } from "@/features/prices/hooks/use-watchlist";
import { stopped } from "@/features/prices/lib/ticker";
import { useMemo, useRef, useState } from "react";
import { symbolOf } from "../lib/areas";
import type { Past } from "../lib/bluesky";
import type { News, Release } from "../lib/types";
import { useFrontPage } from "../lib/use-front-page";
import { type Look, START, type View, viewsFor } from "../lib/views";
import { FeedPanel } from "./feed-panel";
import classes from "./feed-tab.module.css";
import { FrontPage } from "./front-page";
import { ComingUp, MostReported, Timeline } from "./news-rail";
import { SharePrices } from "./share-tags";
import { ViewChips } from "./view-chips";

/** How many the side has room for, and how many the view of only those shows. */
const BESIDE = 9;
const ALONE = 60;
const NONE = {};

interface FeedTabProps {
  news: News;
  /** What fits this side of the site, newest first. */
  releases: Release[];
  side: Side | null;
  past: Past | null;
  names: string[];
  general: boolean;
  silent: number;
  paused: boolean;
  /** This admin's own source can be asked for prices. */
  connected: boolean;
}

/** The front page with everything in order below it, and what's happening now at the side. */
export function FeedTab({
  news,
  releases,
  side,
  past,
  names,
  general,
  silent,
  paused,
  connected,
}: FeedTabProps) {
  const feed = useRef<HTMLDivElement>(null);
  const [asked, setLook] = useState<Look>(START);
  const [reading, setReading] = useState(false);
  const views = viewsFor(side ?? "stocks", past !== null);
  // The other side of the site has other choices
  const chosen = views.find(({ value }) => value === asked.view) ?? views[0];
  const look = chosen.value === asked.view ? asked : START;
  const { view } = look;
  const { own, shares: kept } = useWatchlist(connected && view === "watchlist");
  const shares = useMemo(() => [...own, ...kept], [own, kept]);

  const page = useFrontPage({
    releases,
    now: news.now,
    side,
    past,
    choice: `${general} ${names.join()}`,
    hold: paused || reading,
  });
  // Paused holds the line at the side too
  const [line, setLine] = useState(releases);
  if (!paused && line !== releases) setLine(releases);
  const loadedTo = past?.loadedTo("all") ?? -Infinity;
  const latest = useMemo(
    () => line.filter(({ at }) => (at ?? Infinity) >= loadedTo),
    [line, loadedTo],
  );

  // Only what the front page names, which changes every few minutes. Each change needs a new connection
  const symbols = useMemo(() => {
    const { lead, tiles, sections, leaders, mentioned } = page;
    const shown = [lead, ...tiles, ...sections.flatMap(({ stories }) => stories)].flatMap(
      (story) => story?.lead.why ?? [],
    );
    const said = leaders.flatMap(({ why }) => why ?? []);
    return [...new Set([...shown, ...said, ...mentioned.map(({ name }) => name)].map(symbolOf))]
      .filter((symbol) => symbol !== undefined)
      .sort()
      .join(",");
  }, [page]);
  const still = stopped.use();
  const { live } = useAskedPrices(connected && !still && symbols !== "", symbols);

  const toFeed = () => feed.current?.scrollIntoView?.({ block: "start" });
  const show = (next: View) => {
    setLook({ ...START, view: next });
    // The front page makes way, so the list starts where it was
    if (window.scrollY > 0) window.scrollTo?.({ top: 0 });
  };
  const change = (next: Look) => {
    setLook(next);
    // The front page comes back above the list, which would push it away
    if (next.view !== view) requestAnimationFrame(toFeed);
  };

  return (
    <SharePrices value={connected && !still ? live.prices : NONE}>
      <ViewChips onView={show} view={view} views={views} />
      <div className={classes.columns}>
        <div className={classes.main}>
          {view === "all" ? <FrontPage now={news.now} onView={show} page={page} /> : null}
          {view === "flash" ? (
            <Timeline most={ALONE} releases={latest} today={news.today} />
          ) : (
            <div className={classes.feed} ref={feed}>
              <FeedPanel
                general={general}
                groups={news.groups}
                look={look}
                names={names}
                now={news.now}
                onLook={change}
                onReading={setReading}
                past={past}
                paused={paused}
                releases={releases}
                shares={shares}
                silent={silent}
                title={view === "all" ? "Everything, newest first" : chosen.label}
              />
            </div>
          )}
        </div>
        <aside className={classes.beside}>
          <Timeline most={BESIDE} releases={latest} today={news.today} />
          <MostReported
            onAsk={(words) => {
              setLook({ ...START, asked: words });
              requestAnimationFrame(toFeed);
            }}
            page={page}
          />
          <ComingUp connected={connected} events={news.calendar} today={news.today} />
        </aside>
      </div>
    </SharePrices>
  );
}
