"use client";

import { Panel } from "@/components/page/panel";
import { weekday } from "@/lib/format";
import { Grid, UnstyledButton } from "@mantine/core";
import { IconPlayerPlay } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { type Channel, CHANNELS, FED, onYouTube, playerFor } from "../lib/channels";
import classes from "./watch-panel.module.css";

/** Live news channels, in YouTube's own player. `decision` is the day of the next rate decision, if it's known. */
export function WatchPanel({ decision }: { decision?: string }) {
  const [channel, setChannel] = useState(CHANNELS[0]);
  // YouTube is only asked for anything once someone presses play
  const [playing, setPlaying] = useState(false);
  // Moving to another tab hides this one, and the sound would carry on without it
  useEffect(() => () => setPlaying(false), []);
  const { id, name } = channel;
  const about = (each: Channel) =>
    each.id === FED && decision
      ? `${each.about}. Next: ${weekday(decision)}, 14:30 New York`
      : each.about;

  return (
    <Grid gap="lg">
      <Grid.Col span={{ base: 12, lg: 8 }}>
        <Panel
          note={about(channel)}
          title={name}
          tools={
            <a className={classes.open} href={onYouTube(id)} rel="noopener" target="_blank">
              Open on YouTube
            </a>
          }
        >
          <div className={classes.screen}>
            {playing ? (
              <iframe
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                key={id}
                referrerPolicy="strict-origin-when-cross-origin"
                src={playerFor(id)}
                title={`${name}, live on YouTube`}
              />
            ) : (
              <UnstyledButton
                aria-label={`Play ${name}`}
                className={classes.play}
                onClick={() => setPlaying(true)}
              >
                <IconPlayerPlay aria-hidden size={36} stroke={1.7} />
              </UnstyledButton>
            )}
          </div>
          <p className={classes.note}>
            If YouTube says the video is unavailable, the channel isn’t live now or only plays on
            YouTube.
          </p>
        </Panel>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 4 }}>
        <Panel
          note="Plays in YouTube’s own player, so YouTube sees what you watch. Nothing is recorded here."
          title="Channels"
        >
          <div className={classes.channels}>
            {CHANNELS.map((each) => (
              <UnstyledButton
                aria-pressed={each.id === id}
                className={classes.channel}
                key={each.id}
                onClick={() => setChannel(each)}
              >
                <b>{each.name}</b>
                <span>{about(each)}</span>
              </UnstyledButton>
            ))}
          </div>
        </Panel>
      </Grid.Col>
    </Grid>
  );
}
