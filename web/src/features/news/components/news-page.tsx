"use client";

import { PageHead } from "@/components/page/page-head";
import { SubPages, useTab } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { useMenuSide } from "@/features/dashboard/lib/menu-side";
import { Alert, Button, Stack } from "@mantine/core";
import { IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import type { News } from "../lib/types";
import { useBluesky } from "../lib/bluesky";
import { following } from "../lib/following";
import { generalNews, OUTLETS, outletsOff } from "../lib/outlets";
import { useLatestNews } from "../lib/use-latest-news";
import { onSide, placed, type Writer, writersOf } from "../lib/views";
import { CalendarPanel, type Connection } from "./calendar-panel";
import { ChecksPanel } from "./checks-panel";
import { CollectorPanel } from "./collector-panel";
import { FeedTab } from "./feed-tab";
import { FollowingPanel } from "./following-panel";
import { OutletsPanel } from "./outlets-panel";
import { CoveragePanel } from "./sources-panel";
import { TelegramPanel } from "./telegram-panel";
import { WatchPanel } from "./watch-panel";
import classes from "./news-page.module.css";

const NOBODY: Writer[] = [];
const DECISION = "Interest rate decision";

/** The words that mean new items are on their way. */
const MOVING = new Set(["Live", "Checking"]);

/** What keeps the feed up to date, or null when nothing does. */
const liveWords = ({ collector, checks }: News, stuck: boolean) =>
  stuck
    ? "Not updating"
    : collector
      ? collector.running
        ? "Live"
        : "Not running"
      : checks
        ? "Checking"
        : null;

interface NewsPageProps {
  news: News;
  source: string | null;
  /** Where this admin's own prices come from, which has earnings dates too. */
  connection?: Connection | null;
}

export function NewsPage({ connection = null, ...opened }: NewsPageProps) {
  // Here and not on Sources, so every tab stays up to date
  const { news, source, stuck } = useLatestNews(opened.news, opened.source);
  const real = source !== null;
  const followed = following.use();
  // The samples' dates are made up, and these channels are real
  const decision = real
    ? news.calendar.find(({ day, title }) => title === DECISION && day >= news.today)
    : undefined;
  const [paused, setPaused] = useState(false);
  const live = liveWords(news, stuck);
  const onFeed = useTab(ROUTES.NEWS) === "latest";
  const off = outletsOff.use();
  const general = generalNews.use();
  const side = useMenuSide(ROUTES.NEWS);
  const writers = useMemo(
    () =>
      real
        ? writersOf(
            OUTLETS.filter(({ did }) => !off.includes(did)),
            followed,
          )
        : NOBODY,
    [real, off, followed],
  );
  const names = useMemo(() => writers.map(({ name }) => name), [writers]);
  const { posts, listening, silent, past } = useBluesky(writers);
  const others = useMemo(() => news.releases.map(placed), [news.releases]);
  const everything = useMemo(
    () => [...posts, ...others].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    [posts, others],
  );
  const releases = useMemo(
    () => everything.filter((each) => (general || !real || !each.general) && onSide(side, each)),
    [everything, general, real, side],
  );

  return (
    <Stack gap="xl">
      <PageHead
        source={source}
        title="News"
        tools={
          live && onFeed ? (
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
        {news.checks
          ? "Official releases and what news outlets post, in one feed that keeps coming. Times are New York’s."
          : "Official releases, company filings and what news outlets post, in one feed that keeps coming. Times are New York’s."}
      </PageHead>
      {news.problem ? (
        <Alert color="red" radius="lg" title="News can’t be shown">
          {news.problem}
        </Alert>
      ) : null}
      <SubPages
        label="News"
        page={ROUTES.NEWS}
        parts={{
          latest: (
            <FeedTab
              connected={!!connection?.since}
              general={general}
              names={names}
              news={news}
              past={real ? past : null}
              paused={paused}
              releases={releases}
              side={side}
              silent={silent.length}
            />
          ),
          calendar: (
            <CalendarPanel
              connection={connection}
              events={news.calendar}
              real={real}
              today={news.today}
            />
          ),
          watch: <WatchPanel decision={decision?.day} />,
          sources: (
            <>
              {real ? <OutletsPanel listening={listening} off={off} silent={silent} /> : null}
              {real ? <FollowingPanel accounts={followed} /> : null}
              {news.groups ? <TelegramPanel groups={news.groups} /> : null}
              {news.collector ? <CollectorPanel collector={news.collector} /> : null}
              {news.checks ? <ChecksPanel checks={news.checks} /> : null}
              <CoveragePanel releases={everything} sitesOff={news.sitesOff} />
            </>
          ),
        }}
      />
    </Stack>
  );
}
