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
export function CoveragePanel({ releases, sitesOff }: { releases: Release[]; sitesOff?: boolean }) {
  const covered = new Map<string, Covered>();
  for (const release of releases) {
    const name = release.app ? `${release.publisher} (Telegram)` : release.publisher;
    const before = covered.get(name);
    if (before) before.items += 1;
    else covered.set(name, { name, items: 1, newest: release });
  }
  return (
    <Panel note="Everything in the feed now, by who published it." title="What’s here">
      <DataTable<Covered>
        columns={[
          { name: "From", show: ({ name }) => name },
          {
            name: "Items",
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
        label="Items from each publisher"
        rows={[...covered.values()]}
      />
      <Text c="dimmed" size="sm">
        {sitesOff
          ? "News sites are off. To turn some on, name them in the NEWS_SITES setting. docs/news.md in the project lists them. "
          : null}
        Prices have often moved by the time something arrives here.
      </Text>
    </Panel>
  );
}
