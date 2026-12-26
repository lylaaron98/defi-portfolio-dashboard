"use client";

import { Panel } from "@/components/page/panel";
import { Button, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { Listening } from "../lib/bluesky";
import { type Account, follow, NotFollowed, unfollow } from "../lib/following";
import classes from "./news-page.module.css";

const STATES: Record<Listening, string> = {
  off: "You don’t follow anyone yet.",
  starting: "Connecting to Bluesky.",
  on: "Connected to Bluesky. New posts show as they’re written.",
  trying: "The connection to Bluesky dropped. Trying again.",
};

interface FollowingPanelProps {
  accounts: Account[];
  listening: Listening;
}

/** Whose posts show in the feed, and a place to add more. */
export function FollowingPanel({ accounts, listening }: FollowingPanelProps) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await follow(text);
      setText("");
    } catch (error) {
      setProblem(error instanceof NotFollowed ? error.message : "That didn’t work. Try again.");
    }
    setBusy(false);
  };

  return (
    <Panel
      note="Paste a link to someone’s Bluesky page. Your list stays in this browser, so add them on each device."
      title="Who you follow"
    >
      <form className={classes.follow} onSubmit={add}>
        <TextInput
          aria-label="Bluesky link or name"
          autoCapitalize="none"
          autoComplete="off"
          error={problem}
          onChange={({ currentTarget }) => setText(currentTarget.value)}
          placeholder="https://bsky.app/profile/…"
          radius="xl"
          spellCheck={false}
          value={text}
        />
        <Button disabled={!text.trim()} loading={busy} radius="xl" type="submit">
          Follow
        </Button>
      </form>
      <p className={classes.state}>{STATES[listening]}</p>
      {accounts.length ? (
        <ul aria-label="Who you follow" className={classes.accounts}>
          {accounts.map(({ did, handle, name }) => (
            <li key={did}>
              <div>
                <a href={`https://bsky.app/profile/${did}`} rel="noreferrer" target="_blank">
                  {name}
                </a>
                <span className={classes.quiet}>@{handle}</span>
              </div>
              <Button
                aria-label={`Stop following ${name}`}
                onClick={() => unfollow(did)}
                radius="xl"
                size="xs"
                variant="light"
              >
                Stop following
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}
