"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { amount, fullDay } from "@/lib/format";
import { Group, SegmentedControl, Select } from "@mantine/core";
import { useState } from "react";
import { type Coverage, type Finding, newestFirst } from "../lib/stored";

export const EVERYTHING = "all";
const FIRST = 12;

interface FindingsPanelProps {
  title: string;
  note: string;
  empty: string;
  /** What the table calls the time these cover. */
  time: string;
  found: Finding[];
  coverage: Coverage[];
  which: string;
  onWhich: (id: string) => void;
}

/** Gaps or odd prices, for everything or one instrument. */
export function FindingsPanel(props: FindingsPanelProps) {
  const { title, note, empty, time, found, coverage, which, onWhich } = props;
  const [only, setOnly] = useState("all");
  const rows = newestFirst(found).filter(
    ({ instrument, skip }) =>
      (which === EVERYTHING || instrument === which) && (only === "all" || skip),
  );
  const names = coverage.filter(({ days }) => days.length);

  return (
    <Panel
      note={note}
      title={title}
      tools={
        <Group gap="sm">
          <Select
            allowDeselect={false}
            aria-label="Instrument"
            data={[
              { value: EVERYTHING, label: "Everything" },
              ...names.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={(next) => next && onWhich(next)}
            radius="xl"
            value={which}
            w={180}
          />
          <SegmentedControl
            aria-label={`Which ${title.toLowerCase()}`}
            data={[
              { value: "all", label: "All" },
              { value: "skip", label: "Tests skip" },
            ]}
            onChange={setOnly}
            radius="xl"
            value={only}
          />
        </Group>
      }
    >
      <DataTable<Finding>
        columns={[
          { name: "Instrument", show: ({ name }) => name, sub: ({ day }) => fullDay(day) },
          {
            name: time,
            show: ({ from, to }) => `${from} to ${to}`,
            sub: ({ times }) => (times > 1 ? `${amount(times)} separate times` : null),
          },
          {
            name: "Minutes",
            number: true,
            by: ({ minutes }) => minutes,
            show: ({ minutes }) => amount(minutes),
          },
          { name: "Why", show: ({ reason }) => reason },
          { name: "Tests", show: ({ skip }) => (skip ? "Skip this day" : "Use this day") },
        ]}
        empty={found.length ? "None of these match." : empty}
        first={FIRST}
        id={({ instrument, day, from, what, reason }) =>
          [instrument, day, from, what, reason].join(" ")
        }
        label={title}
        rows={rows}
      />
    </Panel>
  );
}
