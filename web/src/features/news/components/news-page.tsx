"use client";

import { DataTable } from "@/components/page/data-table";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { openTab, SubPages } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { Alert, Button, Grid, SegmentedControl, Stack } from "@mantine/core";
import { useState } from "react";
import { type CalendarEvent, type News, TOPICS } from "../lib/types";
import { useRefresh } from "../lib/use-refresh";
import { CalendarPanel, dueColumns } from "./calendar-panel";
import { ChecksPanel } from "./checks-panel";
import { CollectorPanel } from "./collector-panel";
import { LatestPanel } from "./latest-panel";
import { CoveragePanel } from "./sources-panel";

const NEXT = 4;

/** How often to look again. The collector is on this computer, and the live site asks each publisher. */
const refreshFor = ({ collector, checks }: News) => (collector ? 15_000 : checks ? 60_000 : null);

export function NewsPage({ news, source }: { news: News; source: string | null }) {
  const [topic, setTopic] = useState("All");
  // Here and not on Sources, so every tab stays up to date
  useRefresh(refreshFor(news));
  const wanted = <Item extends { topic: string }>(items: Item[]) =>
    items.filter((item) => topic === "All" || item.topic === topic);
  // The live site has no filings
  const topics = news.checks ? TOPICS.filter((each) => each !== "Filings") : TOPICS;
  const events = wanted(news.calendar);
  const real = source !== null;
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
          ? "Releases straight from the Federal Reserve and US statistics offices, and what’s due next."
          : "Releases straight from the Federal Reserve, US statistics offices and company filings, and what’s due next."}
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
            <>
              {topicSwitch}
              <Grid gap="lg">
                <Grid.Col span={{ base: 12, lg: 7 }}>
                  <LatestPanel onSite={!!news.checks} releases={wanted(news.releases)} />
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
                      empty="Nothing due on this topic."
                      id={({ id }) => id}
                      label="Coming releases"
                      rows={events.slice(0, NEXT)}
                    />
                  </Panel>
                </Grid.Col>
              </Grid>
            </>
          ),
          calendar: (
            <>
              {topicSwitch}
              <CalendarPanel events={events} real={real} today={news.today} />
            </>
          ),
          sources: (
            <>
              {news.collector ? <CollectorPanel collector={news.collector} /> : null}
              {news.checks ? <ChecksPanel checks={news.checks} /> : null}
              <CoveragePanel releases={news.releases} />
            </>
          ),
        }}
      />
    </Stack>
  );
}
