"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { type Column, DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import {
  amount,
  fullDay,
  percent,
  shortDay,
  signedDollars,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { Group, Select, Text } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { dailyTotals, summarise } from "../lib/results";
import { runChoice, testedAlike } from "../lib/runs";
import { VERDICTS } from "../lib/trust";
import type { Gap, TestRun } from "../lib/types";

interface Side {
  run: TestRun;
  result: ReturnType<typeof summarise>;
}

interface Measure {
  name: string;
  show: (side: Side) => string;
  tone?: (side: Side) => ReturnType<typeof toneOf>;
}

const MEASURES: Measure[] = [
  {
    name: "Profit after costs",
    show: ({ result }) => signedDollars(result.profit),
    tone: ({ result }) => toneOf(result.profit),
  },
  {
    name: "How far to trust it",
    show: ({ run }) => (run.own ? "Not worked out" : VERDICTS[run.trust.verdict].name),
  },
  {
    name: "Trades",
    show: ({ result }) => `${amount(result.trades)}${result.tooFew ? " (too few)" : ""}`,
  },
  { name: "Trades won", show: ({ result }) => percent(result.winRate, 0) },
  { name: "Average gain", show: ({ result }) => signedDollars(result.averageGain) },
  { name: "Average loss", show: ({ result }) => signedDollars(result.averageLoss) },
  { name: "Largest fall", show: ({ result }) => signedDollars(result.largestFall) },
  {
    name: "Worst day",
    show: ({ result }) => (result.worstDay ? signedDollars(result.worstDay.result) : "None"),
  },
  { name: "Gap and fees", show: ({ result }) => signedDollars(-result.gapCost - result.fees) },
];

interface CompareRunsProps {
  runs: TestRun[];
  /** The run that's open on Results. */
  picked: string | undefined;
  onPick: (id: string) => void;
  gap: Gap;
  /** The switch between gaps, where there is one. */
  tools: ReactNode;
}

/** Two runs on one chart, by what each had made by the same day. */
export function CompareRuns({ runs: all, picked, onPick, gap, tools }: CompareRunsProps) {
  const runs = all.filter(({ trades }) => trades.length);
  const [asked, setOther] = useState<string>();
  const first = runs.find(({ id }) => id === picked) ?? runs[0];
  const others = runs.filter((run) => run !== first);
  const second = others.find(({ id }) => id === asked) ?? others[0];
  if (!first || !second) {
    return (
      <Panel title="Two runs side by side">
        <Text size="sm">There’s nothing to compare until two of them have trades.</Text>
      </Panel>
    );
  }

  const pair = [first, second];
  const sides = pair.map((run) => ({ run, result: summarise(run.trades, gap) }));
  const { days, totals } = dailyTotals(
    pair.map(({ trades }) => trades),
    gap,
  );
  // Two runs of one rule need more than its name
  const names = pair.map((run) => (first.rule === second.rule ? runChoice(run).label : run.rule));

  return (
    <>
      <Group className="arrive" gap="sm">
        <Select
          allowDeselect={false}
          aria-label="First run"
          data={runs.map(runChoice)}
          maw="100%"
          onChange={(id) => {
            if (!id) return;
            // Picking the other one swaps them
            if (id === second.id) setOther(first.id);
            onPick(id);
          }}
          radius="xl"
          size="md"
          value={first.id}
          w={320}
        />
        <Text c="dimmed" size="sm">
          against
        </Text>
        <Select
          allowDeselect={false}
          aria-label="Second run"
          data={others.map(runChoice)}
          maw="100%"
          onChange={(id) => id && setOther(id)}
          radius="xl"
          size="md"
          value={second.id}
          w={320}
        />
        {tools}
      </Group>
      <Panel
        note={
          testedAlike(first, second)
            ? "Both were tested on the same prices and dates."
            : "These weren’t tested on the same prices and dates, so the higher line isn’t always the better rule."
        }
        title={`${names[0]} against ${names[1]}`}
      >
        <LineChart
          at={(index) => (index ? fullDay(days[index - 1]) : "Before the first trade")}
          axis={wholeDollars}
          dates={spread(days.length + 1, (index) => shortDay(days[Math.max(index - 1, 0)]))}
          format={signedDollars}
          key={`${first.id} ${second.id}`}
          label="What each had made by the end of each day"
          levels={[{ name: "Break even", value: 0 }]}
          series={names.map((name, index) => ({
            name,
            values: totals[index],
            plain: index > 0,
          }))}
        />
        <DataTable<Measure>
          columns={[
            { name: "Measure", show: ({ name }) => name },
            ...sides.map(
              (side, index): Column<Measure> => ({
                name: names[index],
                number: true,
                show: ({ show }) => show(side),
                tone: ({ tone }) => tone?.(side),
              }),
            ),
          ]}
          id={({ name }) => name}
          label="Both runs side by side"
          rows={MEASURES}
        />
      </Panel>
    </>
  );
}
