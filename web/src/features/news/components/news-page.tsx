"use client";

import { DataTable } from "@/components/page/data-table";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { weekday } from "@/lib/format";
import { Alert, Grid, SegmentedControl, Stack } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { type CalendarEvent, type News, TOPICS } from "../lib/types";
import { ChecksPanel } from "./checks-panel";
import { CollectorPanel } from "./collector-panel";
import classes from "./news-page.module.css";

const inDays = (from: string, to: string) => {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
};

const LATEST_NOTE =
  "New York time. A test can use a release only from the minute the app saw it, not the minute it came out.";

export function NewsPage({ news, source }: { news: News; source: string | null }) {
  const [topic, setTopic] = useState("All");
  const wanted = <Item extends { topic: string }>(items: Item[]) =>
    items.filter((item) => topic === "All" || item.topic === topic);
  // The live site has no filings
  const topics = news.checks ? TOPICS.filter((each) => each !== "Filings") : TOPICS;
  const releases = wanted(news.releases);
  // Real timetables give only the time, so these two would be empty
  const extras = [
    { name: "Effect", show: ({ weight }: CalendarEvent): ReactNode => weight },
    {
      name: "Last time",
      number: true,
      show: ({ previous }: CalendarEvent): ReactNode => previous ?? "None",
    },
  ];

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
      <SegmentedControl
        aria-label="Topic"
        className="arrive"
        data={["All", ...topics]}
        onChange={setTopic}
        radius="xl"
        style={{ alignSelf: "flex-start" }}
        value={topic}
      />
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Panel note={news.checks ? "New York time." : LATEST_NOTE} title="Latest">
            {releases.length ? (
              <ul className={classes.releases}>
                {releases.map((release) => (
                  <li key={release.id}>
                    <div className={classes.when}>
                      <b>{weekday(release.day)}</b>
                      <span>
                        Out {release.published}
                        {release.seen ? ", " : ""}
                      </span>
                      {release.seen ? <span>seen {release.seen}</span> : null}
                      {release.delay ? (
                        <span>
                          ({release.delay === "at once" ? release.delay : `${release.delay} later`})
                        </span>
                      ) : null}
                    </div>
                    <div>
                      <h3>
                        {release.link ? (
                          <a href={release.link} rel="noreferrer" target="_blank">
                            {release.title}
                          </a>
                        ) : (
                          release.title
                        )}
                      </h3>
                      {release.summary ? <p>{release.summary}</p> : null}
                      <span className={classes.quiet}>
                        {release.topic}, from {release.publisher}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <span className={classes.quiet}>Nothing on this topic yet.</span>
            )}
          </Panel>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Stack gap="lg">
            <Panel note="New York time." order={2} title="Coming up">
              <DataTable<CalendarEvent>
                columns={[
                  {
                    name: "Release",
                    show: ({ title }) => title,
                    sub: ({ day, time }) => `${weekday(day)}, ${time}, ${inDays(news.today, day)}`,
                  },
                  ...(source ? [] : extras),
                ]}
                empty="Nothing due on this topic."
                id={({ id }) => id}
                label="Coming releases"
                rows={wanted(news.calendar)}
              />
            </Panel>
            {news.collector ? <CollectorPanel collector={news.collector} /> : null}
            {news.checks ? <ChecksPanel checks={news.checks} /> : null}
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
