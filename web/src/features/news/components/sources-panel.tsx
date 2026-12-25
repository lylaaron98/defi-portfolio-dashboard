"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { amount, weekday } from "@/lib/format";
import { Text } from "@mantine/core";
import type { Release } from "../lib/types";

interface Covered {
  name: string;
  items: number;
  newest: Release;
}

/** What each publisher has sent, and what this page never has. `releases` are newest first. */
export function CoveragePanel({ releases }: { releases: Release[] }) {
  const covered = new Map<string, Covered>();
  for (const release of releases) {
    const { publisher: name } = release;
    const before = covered.get(name);
    if (before) before.items += 1;
    else covered.set(name, { name, items: 1, newest: release });
  }
  return (
    <Panel note="Every release on this page now, by who published it." title="What’s here">
      <DataTable<Covered>
        columns={[
          { name: "From", show: ({ name }) => name },
          {
            name: "Releases",
            number: true,
            by: ({ items }) => items,
            show: ({ items }) => amount(items),
          },
          {
            name: "Newest",
            number: true,
            show: ({ newest }) => `${weekday(newest.day)}, ${newest.published}`,
          },
        ]}
        empty="Nothing has arrived yet."
        id={({ name }) => name}
        label="Releases from each publisher"
        rows={[...covered.values()]}
      />
      <Text c="dimmed" size="sm">
        Only official releases. There are no analyst ratings, rumours or breaking stories here, and
        prices have often moved by the time a release arrives.
      </Text>
    </Panel>
  );
}
