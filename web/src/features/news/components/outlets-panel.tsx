"use client";

import { Panel } from "@/components/page/panel";
import { Switch } from "@mantine/core";
import type { Listening } from "../lib/bluesky";
import { type Desk, OUTLETS, switchOutlet } from "../lib/outlets";
import classes from "./news-page.module.css";

const STATES: Record<Listening, string> = {
  off: "Every outlet is off.",
  starting: "Connecting to Bluesky.",
  on: "Connected to Bluesky. New posts show as they’re written.",
  trying: "The connection to Bluesky dropped. Trying again.",
};

const DESKS: { desk: Desk; name: string }[] = [
  { desk: "business", name: "Business" },
  { desk: "world", name: "World" },
  { desk: "officials", name: "Officials and politicians" },
];

interface OutletsPanelProps {
  listening: Listening;
  /** The lasting names of the ones that are switched off, and of the ones that didn't answer. */
  off: string[];
  silent: string[];
}

/** The outlets whose own posts fill the feed, each with a switch. */
export function OutletsPanel({ listening, off, silent }: OutletsPanelProps) {
  return (
    <Panel
      note="What each one posts from its own account on Bluesky. Your choice stays in this browser."
      title="News outlets"
    >
      <p className={classes.state}>{STATES[listening]}</p>
      <div className={classes.desks}>
        {DESKS.map(({ desk, name }) => (
          <fieldset key={desk}>
            <legend>{name}</legend>
            {OUTLETS.filter((outlet) => outlet.desk === desk).map(({ did, handle, name }) => (
              <Switch
                aria-label={name}
                classNames={{ body: classes.outlet, labelWrapper: classes.wide }}
                checked={!off.includes(did)}
                description={`@${handle}${silent.includes(did) ? ". Not answering right now" : ""}`}
                key={did}
                label={name}
                labelPosition="left"
                onChange={({ currentTarget }) => switchOutlet(did, currentTarget.checked)}
              />
            ))}
          </fieldset>
        ))}
      </div>
    </Panel>
  );
}
