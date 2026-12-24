"use client";

import { DataTable } from "@/components/page/data-table";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { weekday } from "@/lib/format";
import { Grid, SegmentedControl, Stack } from "@mantine/core";
import { useState } from "react";
import { type CalendarEvent, type News, TOPICS } from "../lib/types";
import classes from "./news-page.module.css";

const inDays = (from: string, to: string) => {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
};

export function NewsPage({ news, source }: { news: News; source: string | null }) {
  const [topic, setTopic] = useState("All");
  const wanted = <Item extends { topic: string }>(items: Item[]) =>
    items.filter((item) => topic === "All" || item.topic === topic);
  const releases = wanted(news.releases);

  return (
    <Stack gap="xl">
      <PageHead source={source} title="News">
        Releases straight from the Federal Reserve, US statistics offices and company filings, and
        what’s due next.
      </PageHead>
      <SegmentedControl
        aria-label="Topic"
        className="arrive"
        data={["All", ...TOPICS]}
        onChange={setTopic}
        radius="xl"
        style={{ alignSelf: "flex-start" }}
        value={topic}
      />
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Panel
            note="A test can use a release only from the minute the app saw it, not the minute it came out."
            title="Latest"
          >
            {releases.length ? (
              <ul className={classes.releases}>
                {releases.map((release) => (
                  <li key={release.id}>
                    <div className={classes.when}>
                      <b>{weekday(release.day)}</b>
                      <span>Out {release.published}, </span>
                      <span>seen {release.seen}</span>
                    </div>
                    <div>
                      <h3>{release.title}</h3>
                      <p>{release.summary}</p>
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
          <Panel note="New York time." order={2} title="Coming up">
            <DataTable<CalendarEvent>
              columns={[
                {
                  name: "Release",
                  show: ({ title }) => title,
                  sub: ({ day, time }) => `${weekday(day)}, ${time}, ${inDays(news.today, day)}`,
                },
                { name: "Effect", show: ({ weight }) => weight },
                { name: "Last time", number: true, show: ({ previous }) => previous ?? "None" },
              ]}
              empty="Nothing due on this topic."
              id={({ id }) => id}
              label="Coming releases"
              rows={wanted(news.calendar)}
            />
          </Panel>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
