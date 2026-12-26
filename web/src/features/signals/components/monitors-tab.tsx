"use client";

import { DataTable } from "@/components/page/data-table";
import { ActionIcon, Group, SegmentedControl, Switch, Text } from "@mantine/core";
import { IconBell, IconPencil } from "@tabler/icons-react";
import { useState } from "react";
import type { Board, Row } from "../lib/board";
import { kindOf, sentence } from "../lib/monitors";
import { when } from "../lib/show";
import type { State } from "../lib/watch";
import { StateTag } from "./state-tag";

const FILTERS: Record<string, State["show"][] | null> = {
  All: null,
  "Alert or warning": ["alert", "warning"],
  "Muted or off": ["muted", "off"],
};

const about = ({ monitor: { mutedUntil }, state: { show, why } }: Row, now: number) => {
  if (show === "past") return "It alerts once the price goes back and crosses again.";
  if (show !== "muted") return why;
  // A year away stands for until it's turned back on
  return mutedUntil! / 1000 > now + 366 * 86_400
    ? undefined
    : `Until ${when(mutedUntil! / 1000, now)}`;
};

export function MonitorsTab({
  board: { rows, now },
  madeUp,
  act,
  onEdit,
}: {
  board: Board;
  madeUp: boolean;
  act: (order: Parameters<Board["change"]>[0]) => void;
  onEdit: (id: string) => void;
}) {
  const [filter, setFilter] = useState("All");
  const wanted = FILTERS[filter];
  const shown = rows.filter(({ state }) => !wanted || wanted.includes(state.show));
  return (
    <>
      <SegmentedControl
        aria-label="Which monitors"
        data={Object.keys(FILTERS)}
        onChange={setFilter}
        radius="xl"
        style={{ alignSelf: "flex-start" }}
        value={filter}
      />
      <div className="glass-panel arrive" style={{ borderRadius: 28, padding: "24px 16px 12px" }}>
        <DataTable<Row>
          across={3}
          columns={[
            {
              name: "Tell me when",
              show: ({ monitor }) => sentence(monitor),
              sub: ({ monitor }) => kindOf(monitor.rule),
            },
            {
              name: "State",
              show: (row) => (
                <>
                  <StateTag show={row.state.show} />
                  <Text c="dimmed" maw={260} size="xs">
                    {about(row, madeUp ? Date.now() / 1000 : now)}
                  </Text>
                </>
              ),
            },
            {
              name: "Last alert",
              by: ({ alertedAt }) => alertedAt ?? 0,
              show: ({ alertedAt }) => (alertedAt ? when(alertedAt, now) : "Not yet"),
            },
            {
              name: madeUp ? "Alerts in 5 days" : "Alerts in 30 days",
              number: true,
              by: ({ count }) => count,
              show: ({ count }) => count,
            },
            {
              name: "On",
              show: ({ monitor }) => (
                <Switch
                  aria-label={`Watch: ${sentence(monitor)}`}
                  checked={monitor.on}
                  onChange={() => act({ do: "save", monitor: { ...monitor, on: !monitor.on } })}
                  size="md"
                />
              ),
            },
            {
              name: "Change",
              show: ({ monitor, state }) => (
                <Group gap="xs" wrap="nowrap">
                  <ActionIcon
                    aria-label={`Change: ${sentence(monitor)}`}
                    onClick={() => onEdit(monitor.id)}
                    radius="xl"
                    size={40}
                    variant="light"
                  >
                    <IconPencil aria-hidden size={18} />
                  </ActionIcon>
                  {state.show === "muted" ? (
                    <ActionIcon
                      aria-label={`Unmute: ${sentence(monitor)}`}
                      onClick={() => act({ do: "mute", ids: [monitor.id], until: null })}
                      radius="xl"
                      size={40}
                      variant="light"
                    >
                      <IconBell aria-hidden size={18} />
                    </ActionIcon>
                  ) : null}
                </Group>
              ),
            },
          ]}
          empty={filter === "All" ? "No monitors yet." : "None right now."}
          id={({ monitor }) => monitor.id}
          label="Monitors"
          rows={shown}
        />
      </div>
    </>
  );
}
