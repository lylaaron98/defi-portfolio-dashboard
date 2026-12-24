"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import {
  dollars,
  fullDay,
  percent,
  shortDay,
  signedDollars,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { ROUTES } from "@/lib/constants/routes";
import { Alert, Anchor, SegmentedControl, SimpleGrid, Stack } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import { minuteEnd } from "@/features/replay/lib/levels";
import { afterCosts, beforeCosts, ENOUGH_TRADES, runningTotal, summarise } from "../lib/results";
import type { Gap, TestRun, Trade } from "../lib/types";

const GAPS: { value: Gap; label: string }[] = [
  { value: "narrow", label: "Narrow gap" },
  { value: "wide", label: "Wide gap" },
];

const times = (count: number) =>
  count === 0 ? "Not looked at yet" : count === 1 ? "Looked at once" : `Looked at ${count} times`;

/** Minutes after 09:30 as a New York time. */
const clock = (minutes: number) => minuteEnd(minutes - 1);

function RunDetail({ run, gap }: { run: TestRun; gap: Gap }) {
  const result = summarise(run.trades, gap);
  const { trades } = run;
  const named = (index: number) =>
    index === 0 ? "Before the first trade" : `Trade ${index}, ${fullDay(trades[index - 1].day)}`;

  return (
    <>
      <Panel
        note={`Version ${run.version}, tested on ${run.symbol} ${run.kind} from ${fullDay(run.from)} to ${fullDay(run.to)}.`}
        order={2}
        title={run.rule}
      >
        {result.tooFew ? (
          <Alert
            color="yellow"
            icon={<IconAlertTriangle aria-hidden />}
            radius="lg"
            title="Too few trades to judge"
            variant="light"
          >
            This run made {result.trades}. With fewer than {ENOUGH_TRADES}, luck explains the result
            as well as the rule does.
          </Alert>
        ) : null}
        <Figures
          items={[
            {
              label: "Profit after costs",
              value: signedDollars(result.profit),
              tone: toneOf(result.profit),
              note: run.kind === "options" ? "An estimate" : undefined,
            },
            { label: "Trades won", value: percent(result.winRate, 0), note: `of ${result.trades}` },
            { label: "Average gain", value: signedDollars(result.averageGain) },
            { label: "Average loss", value: signedDollars(result.averageLoss) },
            {
              label: "Largest fall",
              value: signedDollars(result.largestFall),
              note: "From its highest point",
            },
            {
              label: "Worst day",
              value: result.worstDay ? signedDollars(result.worstDay.result) : "None",
              note: result.worstDay ? fullDay(result.worstDay.day) : undefined,
            },
          ]}
        />
        <LineChart
          at={named}
          axis={wholeDollars}
          dates={spread(trades.length + 1, (index) => shortDay(trades[Math.max(index - 1, 0)].day))}
          format={signedDollars}
          key={run.id}
          label={`${run.rule} running total after each trade`}
          levels={[{ name: "Break even", value: 0 }]}
          series={[
            { name: "Narrow gap", values: runningTotal(trades, "narrow") },
            { name: "Wide gap", values: runningTotal(trades, "wide"), plain: true },
          ]}
        />
      </Panel>

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Panel order={3} title="From prices to profit">
          <Lines
            items={[
              { label: "Before costs", value: signedDollars(result.before) },
              {
                label: `Gap between buying and selling, ${gap}`,
                value: signedDollars(-result.gapCost),
              },
              { label: "Fees", value: signedDollars(-result.fees) },
              {
                label: "Profit after costs",
                value: signedDollars(result.profit),
                tone: toneOf(result.profit),
                total: true,
              },
            ]}
          />
        </Panel>
        <Panel order={3} title="How it was tested">
          <Lines
            items={[
              { label: "Prices", value: run.prices },
              { label: "Simulator", value: run.simulator },
              {
                label: "Kept apart for a final check",
                value: `${fullDay(run.finalCheck.from)} to ${fullDay(run.finalCheck.to)}`,
              },
              { label: "Final check", value: times(run.finalCheck.uses) },
            ]}
          />
        </Panel>
      </SimpleGrid>

      <Panel
        note="Each result is its price change, less its gap and its fees. Replay opens that day."
        order={4}
        title="Every trade"
      >
        <DataTable<Trade>
          columns={[
            {
              name: "Trade",
              show: ({ name }) => name,
              sub: ({ day, boughtAt, soldAt }) =>
                `${fullDay(day)}, ${clock(boughtAt)} to ${clock(soldAt)}`,
            },
            { name: "Bought", number: true, show: ({ bought }) => dollars(bought) },
            { name: "Sold", number: true, show: ({ sold }) => dollars(sold) },
            { name: "Shares", number: true, wide: true, show: ({ shares }) => shares },
            {
              name: "Before costs",
              number: true,
              by: beforeCosts,
              show: (trade) => signedDollars(beforeCosts(trade)),
            },
            {
              name: "Gap",
              number: true,
              wide: true,
              show: ({ gapCost }) => signedDollars(-gapCost[gap]),
            },
            { name: "Fees", number: true, wide: true, show: ({ fees }) => signedDollars(-fees) },
            {
              name: "Result",
              number: true,
              by: (trade) => afterCosts(trade, gap),
              show: (trade) => signedDollars(afterCosts(trade, gap)),
              tone: (trade) => toneOf(afterCosts(trade, gap)),
            },
            {
              name: "Look back",
              show: ({ day }) => (
                <Anchor
                  c="var(--app-accent)"
                  component={Link}
                  href={`${ROUTES.REPLAY}?symbol=${run.symbol}&day=${day}`}
                  prefetch={false}
                  size="sm"
                  underline="always"
                >
                  Replay<span className="only-heard"> {fullDay(day)}</span>
                </Anchor>
              ),
            },
          ]}
          first={8}
          id={({ id }) => id}
          key={run.id}
          label={`Trades by ${run.rule}`}
          rows={trades}
        />
      </Panel>
    </>
  );
}

export function TestingPage({ runs, source }: { runs: TestRun[]; source: string | null }) {
  const [picked, setPicked] = useState(runs[0]?.id);
  const [gap, setGap] = useState<Gap>("narrow");
  const run = runs.find(({ id }) => id === picked);
  const profit = (each: TestRun) => summarise(each.trades, gap).profit;

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Trading">
        How your trading rules would have done on past prices. Nothing here places a real order.
      </PageHead>

      <Panel
        note="Pick a run to see how it got there. The gap is the assumed distance between the price to buy and the price to sell."
        title="Test runs"
        tools={
          <SegmentedControl
            aria-label="Assumed gap"
            data={GAPS}
            onChange={setGap}
            radius="xl"
            value={gap}
          />
        }
      >
        <DataTable<TestRun>
          columns={[
            {
              name: "Rule",
              show: ({ rule }) => rule,
              sub: ({ version, symbol, kind }) => `Version ${version}, ${symbol} ${kind}`,
            },
            {
              name: "Trades",
              number: true,
              by: (each) => each.trades.length,
              show: (each) => each.trades.length,
            },
            {
              name: "Won",
              number: true,
              by: (each) => summarise(each.trades, gap).winRate,
              show: (each) => percent(summarise(each.trades, gap).winRate, 0),
            },
            {
              name: "Largest fall",
              number: true,
              by: (each) => summarise(each.trades, gap).largestFall,
              show: (each) => signedDollars(summarise(each.trades, gap).largestFall),
            },
            {
              name: "After costs",
              number: true,
              by: profit,
              show: (each) => signedDollars(profit(each)),
              tone: (each) => toneOf(profit(each)),
            },
            {
              name: "Final check",
              wide: true,
              show: ({ finalCheck }) => times(finalCheck.uses),
            },
          ]}
          empty="No runs yet. They’ll show here once a rule has been tested."
          id={({ id }) => id}
          label="Test runs"
          onPick={({ id }) => setPicked(id)}
          picked={picked}
          rows={runs}
        />
      </Panel>

      {run ? <RunDetail gap={gap} run={run} /> : null}
    </Stack>
  );
}
