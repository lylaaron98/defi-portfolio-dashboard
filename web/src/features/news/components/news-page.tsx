"use client";

import { DataTable } from "@/components/page/data-table";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { openTab, SubPages } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { useMenuSide } from "@/features/dashboard/lib/menu-side";
import { Alert, Button, SegmentedControl, Stack } from "@mantine/core";
import { useMemo, useState } from "react";
import { type CalendarEvent, type News, TOPICS } from "../lib/types";
import { useBluesky } from "../lib/bluesky";
import { following } from "../lib/following";
import { generalNews, OUTLETS, outletsOff } from "../lib/outlets";
import { useLatestNews } from "../lib/use-latest-news";
import { onSide, placed, type Writer, writersOf } from "../lib/views";
import { CalendarPanel, dueColumns } from "./calendar-panel";
import { ChecksPanel } from "./checks-panel";
import { CollectorPanel } from "./collector-panel";
import { FeedPanel } from "./feed-panel";
import { FollowingPanel } from "./following-panel";
import { OutletsPanel } from "./outlets-panel";
import { CoveragePanel } from "./sources-panel";
import { WatchPanel } from "./watch-panel";
import classes from "./news-page.module.css";

const NEXT = 4;
const NOBODY: Writer[] = [];
const DECISION = "Interest rate decision";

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

export function NewsPage(opened: { news: News; source: string | null }) {
  const [topic, setTopic] = useState("All");
  // Here and not on Sources, so every tab stays up to date
  const { news, source, stuck } = useLatestNews(opened.news, opened.source);
  // The live site has no filings
  const topics = news.checks ? TOPICS.filter((each) => each !== "Filings") : TOPICS;
  const events = news.calendar.filter((event) => topic === "All" || event.topic === topic);
  const real = source !== null;
  const followed = following.use();
  // The samples' dates are made up, and these channels are real
  const decision = real
    ? news.calendar.find(({ day, title }) => title === DECISION && day >= news.today)
    : undefined;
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
  const topicSwitch = (
    <SegmentedControl
      aria-label="Topic"
      className="arrive"
      data={["All", ...topics]}
      onChange={setTopic}
      radius="xl"
      style={{ alignSelf: "flex-start" }}
      value={topic}
    />
  );

  return (
    <Stack gap="xl">
      <PageHead source={source} title="News">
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
            <div className={classes.columns}>
              <div>
                <FeedPanel
                  live={liveWords(news, stuck)}
                  now={news.now}
                  releases={releases}
                  names={names}
                  general={general}
                  side={side}
                  past={real ? past : null}
                  silent={silent.length}
                />
              </div>
              <aside className={classes.beside}>
                <Panel
                  note="New York time."
                  order={2}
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
                  <DataTable<CalendarEvent>
                    columns={dueColumns(news.today, real)}
                    empty="Nothing due."
                    id={({ id }) => id}
                    label="Coming releases"
                    rows={news.calendar.slice(0, NEXT)}
                  />
                </Panel>
              </aside>
            </div>
          ),
          calendar: (
            <>
              {topicSwitch}
              <CalendarPanel events={events} real={real} today={news.today} />
            </>
          ),
          watch: <WatchPanel decision={decision?.day} />,
          sources: (
            <>
              {real ? <OutletsPanel listening={listening} off={off} silent={silent} /> : null}
              {real ? <FollowingPanel accounts={followed} /> : null}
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
