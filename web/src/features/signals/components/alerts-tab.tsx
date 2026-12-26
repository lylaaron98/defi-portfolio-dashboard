"use client";

import { Panel } from "@/components/page/panel";
import { Button, Group, Text, Title } from "@mantine/core";
import { IconChartLine } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import { type Board, pressing, type Row } from "../lib/board";
import { sentence } from "../lib/monitors";
import type { SavedEvent } from "../lib/saved";
import { chartLink, figures, limitPrice, when, WHY } from "../lib/show";
import type { State } from "../lib/watch";
import { muteFor, MuteMenu } from "./mute-menu";
import classes from "./signals.module.css";
import { StateTag } from "./state-tag";

const FIRST = 8;

/** The last hour and a half, with a dashed line where the limit is. */
function Spark({ row }: { row: Row }) {
  const { points } = row;
  if (points.length < 2) return null;
  const limit = limitPrice(row);
  const prices = [...points.map(({ price }) => price), ...(limit === null ? [] : [limit])];
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const [first, last] = [points[0].at, points[points.length - 1].at];
  const down = (price: number) => 6 + ((high - price) / (high - low || 1)) * 88;
  const across = (at: number) => ((at - first) / (last - first || 1)) * 100;
  const path = points
    .map(({ at, price }, index) => `${index ? "L" : "M"}${across(at)} ${down(price)}`)
    .join("");
  return (
    <svg aria-hidden className={classes.spark} preserveAspectRatio="none" viewBox="0 0 100 100">
      {limit === null ? null : <path className={classes.limit} d={`M0 ${down(limit)}H100`} />}
      <path d={path} />
    </svg>
  );
}

function NowCard({ row, onMute }: { row: Row; onMute: (until: number) => void }) {
  const { monitor, state } = row;
  const shown = figures(row);
  const text = sentence(monitor);
  return (
    <article aria-label={text} className={`${classes.card} glass-panel`} data-show={state.show}>
      <StateTag show={state.show} />
      <Title order={3} size="h4" style={{ textWrap: "balance" }}>
        {text}
      </Title>
      {shown ? (
        <div>
          <b className={classes.main}>{shown.main}</b>
          <Text c="dimmed" mt={4} size="sm">
            {shown.about}
          </Text>
        </div>
      ) : null}
      <Spark row={row} />
      <Group gap="xs">
        <Button
          component={Link}
          href={chartLink(monitor)}
          leftSection={<IconChartLine aria-hidden size={16} />}
          radius="xl"
          variant="light"
        >
          Open chart
        </Button>
        <MuteMenu about={text} onMute={onMute} />
      </Group>
    </article>
  );
}

function why({ said, id }: SavedEvent, rows: Row[]) {
  if (said !== "alert") return WHY[said];
  const kind = rows.find(({ monitor }) => monitor.id === id)?.monitor.rule.kind;
  return kind === "strategy" ? "When a candle ended" : kind ? WHY.alert[kind] : "Reached its limit";
}

function Happened({ board: { events, rows, now } }: { board: Board }) {
  const [all, setAll] = useState(false);
  if (!events.length) {
    return (
      <Text c="dimmed" size="sm">
        Nothing yet. Alerts are listed here for 30 days, with the limit you set but not the price at
        the time.
      </Text>
    );
  }
  return (
    <div>
      <ul className={classes.events}>
        {(all ? events : events.slice(0, FIRST)).map((event) => (
          <li key={`${event.id} ${event.at} ${event.said}`}>
            <time dateTime={new Date(event.at * 1000).toISOString()}>{when(event.at, now)}</time>
            <StateTag show={event.said} />
            <span>
              <Text fw={600} size="sm">
                {event.text}
              </Text>
              <Text c="dimmed" size="xs">
                {why(event, rows)}
              </Text>
            </span>
          </li>
        ))}
      </ul>
      {events.length > FIRST ? (
        <Button mt="sm" onClick={() => setAll(!all)} radius="xl" size="xs" variant="light">
          {all ? `Show the last ${FIRST}` : `Show all ${events.length}`}
        </Button>
      ) : null}
    </div>
  );
}

const COUNTED: State["show"][] = [
  "alert",
  "warning",
  "ok",
  "past",
  "waiting",
  "blocked",
  "muted",
  "off",
];

export function AlertsTab({
  board,
  act,
}: {
  board: Board;
  act: (order: Parameters<Board["change"]>[0]) => void;
}) {
  const { rows } = board;
  const now = pressing(rows);
  const on = rows.filter(({ monitor }) => monitor.on);
  const loud = on.filter(({ state }) => state.show !== "muted").map(({ monitor }) => monitor.id);
  const muted = on.filter(({ state }) => state.show === "muted").map(({ monitor }) => monitor.id);
  const waits = on.length > 0 && on.every(({ state }) => state.show === "waiting");

  return (
    <>
      <section aria-label="Now">
        <Title mb="md" order={2} size="h3">
          Now
        </Title>
        {now.length ? (
          <div className={classes.cards}>
            {now.map((row) => (
              <NowCard
                key={row.monitor.id}
                onMute={(until) => act({ do: "mute", ids: [row.monitor.id], until })}
                row={row}
              />
            ))}
          </div>
        ) : (
          <Text c="dimmed" size="sm">
            {waits
              ? `${on[0].state.why ?? "Waiting for the first prices."}`
              : "No monitor is over its limit."}
          </Text>
        )}
      </section>
      <div className={classes.split}>
        <Panel note="New York time. The price at the time isn’t kept." title="What happened">
          <Happened board={board} />
        </Panel>
        <Panel order={2} title={rows.length === 1 ? "1 monitor" : `${rows.length} monitors`}>
          <ul className={classes.counts}>
            {COUNTED.map((show) => ({
              show,
              count: rows.filter(({ state }) => state.show === show).length,
            }))
              .filter(({ count }) => count)
              .map(({ show, count }) => (
                <li key={show}>
                  <StateTag show={show} />
                  <b>{count}</b>
                </li>
              ))}
          </ul>
          <Group gap="xs">
            {loud.length ? (
              <>
                <Button
                  onClick={() => act({ do: "mute", ids: loud, until: muteFor.hour() })}
                  radius="xl"
                  variant="light"
                >
                  Mute all for 1 hour
                </Button>
                <Button
                  onClick={() => act({ do: "mute", ids: loud, until: muteFor.tomorrow() })}
                  radius="xl"
                  variant="light"
                >
                  Until tomorrow
                </Button>
              </>
            ) : null}
            {muted.length ? (
              <Button
                onClick={() => act({ do: "mute", ids: muted, until: null })}
                radius="xl"
                variant="light"
              >
                Unmute {muted.length === 1 ? "1 monitor" : `${muted.length} monitors`}
              </Button>
            ) : null}
          </Group>
        </Panel>
      </div>
    </>
  );
}
