"use client";

import { type Column, DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { fullDay, weekday } from "@/lib/format";
import { ROUTES } from "@/lib/constants/routes";
import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Grid,
  Group,
  SegmentedControl,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import { byDay, inDays, monthsFrom, weeksOf } from "../lib/calendar";
import { momentOf, onThisDevice } from "../lib/new-york";
import { type CalendarEvent, DUE_TOPICS } from "../lib/types";
import { useEarnings } from "../lib/use-earnings";
import classes from "./calendar-panel.module.css";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CLOCKS = [
  { value: "new-york", label: "New York time" },
  { value: "device", label: "My time" },
];

/** How many fit in a day's square, and in the list before a button for the rest. */
const IN_A_DAY = 2;
const IN_THE_LIST = 12;

const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    Date.parse(`${month}-01`),
  );

// Real timetables give only the time, so these two would be empty
const EXTRAS: Column<CalendarEvent>[] = [
  { name: "Effect", show: ({ weight }) => weight },
  { name: "Last time", number: true, show: ({ previous }) => previous ?? "None" },
];

/** The columns of a list of what's due, wherever it's shown. */
export const dueColumns = (today: string, real: boolean): Column<CalendarEvent>[] => [
  {
    name: "Event",
    show: ({ title }) => title,
    sub: ({ about, day, time, when }) => (
      <>
        {about ? (
          <>
            {about}
            <br />
          </>
        ) : null}
        {[weekday(day), time ?? when, inDays(today, day)].filter(Boolean).join(", ")}
      </>
    ),
  },
  ...(real ? [] : EXTRAS),
];

/** Names what's due on a day, without reading out a hundred companies. */
const named = (due: CalendarEvent[]) =>
  [
    ...due.slice(0, IN_A_DAY).map(({ title }) => title),
    ...(due.length > IN_A_DAY ? [`${due.length - IN_A_DAY} more`] : []),
  ].join(", ");

/** Where someone's own prices come from. `since` is null until they connect it. */
export interface Connection {
  source: string;
  since: number | null;
}

interface CalendarPanelProps {
  connection: Connection | null;
  /** Everything but earnings, soonest first, in New York time. */
  events: CalendarEvent[];
  today: string;
  real: boolean;
}

/** What's due, a month at a time. */
export function CalendarPanel({
  connection,
  events: given,
  today: inYork,
  real,
}: CalendarPanelProps) {
  const [topic, setTopic] = useState("All");
  // The day on this device is only known once it's asked for. A sample keeps its made-up one
  const [device, setDevice] = useState<string | null>(null);
  const [asked, setMonth] = useState<string>();
  const [picked, setPicked] = useState<string | null>(null);
  const today = device ?? inYork;
  // Something with only a day keeps New York's
  const official = device
    ? given.map((event) =>
        event.time ? { ...event, ...onThisDevice(momentOf(event.day, event.time)) } : event,
      )
    : given;

  const months = monthsFrom(today, official.at(-1)?.day ?? today);
  // Opens on the next release, which can be a month or two away
  const at = Math.max(months.indexOf(asked ?? official[0]?.day.slice(0, 7) ?? months[0]), 0);
  const month = months[at];
  const connected = !!connection?.since;
  const earnings = useEarnings(month, connected);
  const events = [...official, ...earnings.events]
    .filter((event) => topic === "All" || event.topic === topic)
    .sort(byDay);
  const inMonth = events.filter(({ day }) => day.startsWith(month));
  const chosen = inMonth.some(({ day }) => day === picked) ? picked : null;
  const shown = chosen ? inMonth.filter(({ day }) => day === chosen) : inMonth;
  const where = device ? "Your device’s time." : "New York time.";

  const turn = (by: number) => {
    setMonth(months[at + by]);
    setPicked(null);
  };

  return (
    <>
      <SegmentedControl
        aria-label="Topic"
        className="arrive"
        data={["All", ...DUE_TOPICS]}
        onChange={(next) => {
          setTopic(next);
          setPicked(null);
        }}
        radius="xl"
        style={{ alignSelf: "flex-start" }}
        value={topic}
      />
      {earnings.problem ? (
        <Alert color="red" radius="lg" title="Earnings dates can’t be shown">
          {earnings.problem}
        </Alert>
      ) : null}
      {real ? (
        <Text c="dimmed" role="status" size="sm">
          {earnings.loading ? (
            "Looking up earnings dates."
          ) : connected ? (
            `Earnings are the 20 largest US companies reporting each day, from ${connection.source}. A date can still change.`
          ) : connection ? (
            <>
              To see earnings dates too, connect {connection.source} in{" "}
              <Anchor component={Link} href={ROUTES.SETTINGS} inherit>
                Settings
              </Anchor>
              .
            </>
          ) : (
            "Earnings dates only show on the live site, to an admin who has connected their prices."
          )}
        </Text>
      ) : null}
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Panel
            note={`${where} Pick a day to see only what’s due on it.`}
            title={monthName(month)}
            tools={
              <Group gap="xs">
                <ActionIcon
                  aria-label="Month before"
                  disabled={at === 0}
                  onClick={() => turn(-1)}
                  radius="xl"
                  size="lg"
                  variant="light"
                >
                  <IconChevronLeft aria-hidden size={18} />
                </ActionIcon>
                <ActionIcon
                  aria-label="Month after"
                  disabled={at === months.length - 1}
                  onClick={() => turn(1)}
                  radius="xl"
                  size="lg"
                  variant="light"
                >
                  <IconChevronRight aria-hidden size={18} />
                </ActionIcon>
              </Group>
            }
          >
            <SegmentedControl
              aria-label="Whose time"
              data={CLOCKS}
              onChange={(clock) => {
                setPicked(null);
                setDevice(
                  clock === "device" ? (real ? onThisDevice(Date.now()).day : inYork) : null,
                );
              }}
              radius="xl"
              style={{ alignSelf: "flex-start" }}
              value={device ? "device" : "new-york"}
            />
            <div>
              <table aria-label={monthName(month)} className={classes.month}>
                <thead>
                  <tr>
                    {WEEKDAYS.map((name) => (
                      <th abbr={name} key={name} scope="col">
                        {name.slice(0, 3)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeksOf(month).map((week, row) => (
                    <tr key={row}>
                      {week.map((day, column) => {
                        if (!day) return <td key={column} />;
                        const due = events.filter((event) => event.day === day);
                        const number = Number(day.slice(8));
                        return (
                          <td
                            aria-current={day === today ? "date" : undefined}
                            data-past={day < today || undefined}
                            key={column}
                          >
                            {due.length ? (
                              <UnstyledButton
                                aria-label={`${fullDay(day)}, ${named(due)}`}
                                aria-pressed={day === chosen}
                                className={classes.day}
                                onClick={() => setPicked(day === chosen ? null : day)}
                              >
                                <b>{number}</b>
                                {due.slice(0, IN_A_DAY).map(({ id, title }) => (
                                  <span key={id}>{title}</span>
                                ))}
                                {due.length > IN_A_DAY ? (
                                  <span>{due.length - IN_A_DAY} more</span>
                                ) : null}
                              </UnstyledButton>
                            ) : (
                              <div className={classes.day}>
                                <b>{number}</b>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Panel
            note={where}
            order={2}
            title={chosen ? `Due ${weekday(chosen)}` : `Due in ${monthName(month)}`}
            tools={
              chosen ? (
                <Button onClick={() => setPicked(null)} radius="xl" size="xs" variant="light">
                  Whole month
                </Button>
              ) : null
            }
          >
            <DataTable<CalendarEvent>
              columns={dueColumns(today, real)}
              empty={
                events.length
                  ? "Nothing due on this topic this month."
                  : "Nothing due on this topic."
              }
              first={IN_THE_LIST}
              id={({ id }) => id}
              // Another month or day starts with the first few again
              key={`${month} ${chosen} ${topic}`}
              label="Due this month"
              rows={shown}
            />
          </Panel>
        </Grid.Col>
      </Grid>
    </>
  );
}
