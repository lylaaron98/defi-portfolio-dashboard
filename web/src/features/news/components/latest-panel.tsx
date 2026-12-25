"use client";

import { Panel } from "@/components/page/panel";
import { amount, weekday } from "@/lib/format";
import { Button, TextInput } from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import type { Release } from "../lib/types";
import classes from "./news-page.module.css";

const FIRST = 20;

const LATEST_NOTE =
  "New York time. A test can use a release only from the minute the app saw it, not the minute it came out.";

interface LatestPanelProps {
  /** On the picked topic, newest first. */
  releases: Release[];
  /** The live site doesn't keep track of when it saw each one. */
  onSite: boolean;
}

/** What has come out, with a search through all of it. */
export function LatestPanel({ releases, onSite }: LatestPanelProps) {
  const [asked, setAsked] = useState("");
  const [all, setAll] = useState(false);
  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const found = releases.filter(({ title, summary, publisher }) => {
    const text = `${title} ${summary} ${publisher}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const shown = all ? found : found.slice(0, FIRST);

  return (
    <Panel note={onSite ? "New York time." : LATEST_NOTE} title="Latest">
      <TextInput
        aria-label="Search these releases"
        leftSection={<IconSearch aria-hidden size={16} />}
        maw={360}
        onChange={({ currentTarget }) => setAsked(currentTarget.value)}
        placeholder="Search these releases"
        radius="xl"
        type="search"
        value={asked}
      />
      {words.length ? (
        <span className={classes.quiet} role="status">
          {amount(found.length)} of {amount(releases.length)} releases
        </span>
      ) : null}
      {shown.length ? (
        <ul className={classes.releases}>
          {shown.map((release) => (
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
        <span className={classes.quiet}>
          {words.length ? "None of them mention that." : "Nothing on this topic yet."}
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
