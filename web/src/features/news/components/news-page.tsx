"use client";

import { DataTable } from "@/components/page/data-table";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { openTab, SubPages } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { Alert, Button, Grid, SegmentedControl, Stack } from "@mantine/core";
import { useMemo, useState } from "react";
import { type CalendarEvent, type News, TOPICS } from "../lib/types";
import { useBluesky } from "../lib/bluesky";
import { type Account, following } from "../lib/following";
import { useRefresh } from "../lib/use-refresh";
import { CalendarPanel, dueColumns } from "./calendar-panel";
import { ChecksPanel } from "./checks-panel";
import { CollectorPanel } from "./collector-panel";
import { FeedPanel } from "./feed-panel";
import { FollowingPanel } from "./following-panel";
import { CoveragePanel } from "./sources-panel";
import { WatchPanel } from "./watch-panel";

const NEXT = 4;
const NOBODY: Account[] = [];
const DECISION = "Interest rate decision";

/** How often to look again. The live site asks each publisher less often than that. */
const EVERY = 15_000;

/** What keeps the feed up to date, or null when nothing does. */
const liveWords = ({ collector, checks }: News) =>
  collector ? (collector.running ? "Live" : "Not running") : checks ? "Checking" : null;

export function NewsPage({ news, source }: { news: News; source: string | null }) {
  const [topic, setTopic] = useState("All");
  // Here and not on Sources, so every tab stays up to date
  useRefresh(news.collector || news.checks ? EVERY : null, !!news.collector);
  // The live site has no filings
  const topics = news.checks ? TOPICS.filter((each) => each !== "Filings") : TOPICS;
  const events = news.calendar.filter((event) => topic === "All" || event.topic === topic);
  const real = source !== null;
  const followed = following.use();
  // The samples' dates are made up, and these channels are real
  const decision = real
    ? news.calendar.find(({ day, title }) => title === DECISION && day >= news.today)
    : undefined;
  const { posts, listening } = useBluesky(real ? followed : NOBODY);
  const releases = useMemo(
    () => [...posts, ...news.releases].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    [news.releases, posts],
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
          ? "Official releases, news sites and Bluesky in one feed, newest first, and what’s due next."
          : "Official releases, company filings, news sites and Bluesky in one feed, newest first, and what’s due next."}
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
            <Grid gap="lg">
              <Grid.Col span={{ base: 12, lg: 7 }}>
                <FeedPanel
                  live={liveWords(news)}
                  now={news.now}
                  onSite={!!news.checks}
                  releases={releases}
                  social={real}
                />
              </Grid.Col>
              <Grid.Col span={{ base: 12, lg: 5 }}>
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
              </Grid.Col>
            </Grid>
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
              {real ? <FollowingPanel accounts={followed} listening={listening} /> : null}
              {news.collector ? <CollectorPanel collector={news.collector} /> : null}
              {news.checks ? <ChecksPanel checks={news.checks} /> : null}
              <CoveragePanel releases={releases} sitesOff={news.sitesOff} />
            </>
          ),
        }}
      />
    </Stack>
  );
}
