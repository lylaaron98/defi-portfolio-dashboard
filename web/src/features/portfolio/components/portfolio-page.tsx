"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { ShareList } from "@/components/charts/share-list";
import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import {
  amount,
  cents,
  dollars,
  fullDay,
  shortDay,
  signedDollars,
  signedPercent,
  toneOf,
  shortDollars,
} from "@/lib/format";
import { Grid, SegmentedControl, Select, Stack } from "@mantine/core";
import { useState } from "react";
import {
  dayChange,
  type Holding,
  type Holdings,
  type Place,
  PLACES,
  totalOf,
  worth,
} from "../lib/holdings";

const RANGES = [
  { value: "31", label: "1M" },
  { value: "183", label: "6M" },
  { value: "366", label: "1Y" },
];

export function PortfolioPage({
  portfolio: { holdings, history },
  source,
}: {
  portfolio: Holdings;
  source: string | null;
}) {
  const [range, setRange] = useState("183");
  const [place, setPlace] = useState<Place | "All">("All");

  const total = totalOf(holdings);
  const today = cents(holdings.reduce((sum, holding) => sum + (dayChange(holding) ?? 0), 0));
  const unpriced = holdings.filter(({ price }) => price === null).length;
  const days = history.slice(-Number(range));
  const change = cents(days[days.length - 1].total - days[0].total);
  const used = PLACES.filter((each) => holdings.some((holding) => holding.place === each));
  const parts = used.map((name) => ({
    name,
    value: totalOf(holdings.filter((holding) => holding.place === name)),
  }));

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Portfolio">
        Everything you hold in one place, and how its value has changed.
      </PageHead>

      <Panel
        title="Total value"
        tools={
          <SegmentedControl
            aria-label="Time range"
            data={RANGES}
            onChange={setRange}
            radius="xl"
            value={range}
          />
        }
      >
        <Figures
          items={[
            {
              label: "Now",
              value: dollars(total),
              note: unpriced
                ? `Leaves out ${unpriced} ${unpriced === 1 ? "token" : "tokens"} with no known price`
                : undefined,
            },
            {
              label: "Since yesterday",
              value: signedDollars(today),
              tone: toneOf(today),
              note: signedPercent((today / (total - today)) * 100),
            },
            {
              label: `Since ${fullDay(days[0].day)}`,
              value: signedDollars(change),
              tone: toneOf(change),
              note: signedPercent((change / days[0].total) * 100),
            },
          ]}
        />
        <LineChart
          at={(index) => fullDay(days[index].day)}
          axis={shortDollars}
          dates={spread(days.length, (index) => shortDay(days[index].day))}
          format={dollars}
          key={range}
          label="Total value over time"
          series={[{ name: "Total value", values: days.map((each) => each.total) }]}
        />
      </Panel>

      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Panel order={2} title="Where it sits">
            <ShareList parts={parts} />
          </Panel>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Panel
            order={2}
            title="What you hold"
            tools={
              <Select
                allowDeselect={false}
                aria-label="Kind of holding"
                data={["All", ...used]}
                onChange={(next) => next && setPlace(next)}
                radius="xl"
                value={place}
                w={200}
              />
            }
          >
            <DataTable<Holding>
              across={3}
              columns={[
                { name: "Holding", show: (each) => each.name, sub: ({ detail }) => detail },
                {
                  name: "Amount",
                  number: true,
                  show: (each) => (each.amount === 1 ? "1" : amount(each.amount)),
                },
                {
                  name: "Price",
                  number: true,
                  wide: true,
                  show: ({ price }) => (price === null ? "No price" : dollars(price)),
                },
                {
                  name: "Last day",
                  number: true,
                  by: (each) => dayChange(each) ?? 0,
                  show: ({ change: moved }) => (moved === null ? "Unknown" : signedPercent(moved)),
                  tone: ({ change: moved }) => (moved === null ? undefined : toneOf(moved)),
                },
                {
                  name: "Value",
                  number: true,
                  by: (each) => worth(each) ?? -Infinity,
                  show: (each) => {
                    const value = worth(each);
                    return value === null ? "No price" : dollars(value);
                  },
                },
              ]}
              id={({ id }) => id}
              label="Holdings"
              rows={holdings.filter((each) => place === "All" || each.place === place)}
            />
          </Panel>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
