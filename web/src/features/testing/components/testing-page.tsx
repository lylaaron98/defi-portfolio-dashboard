"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { type Column, DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { openTab, SubPages } from "@/components/page/sub-pages";
import {
  dollars,
  fullDay,
  percent,
  shortDay,
  signedDollars,
  signedPercent,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { NothingYet } from "@/features/demo/components/nothing-yet";
import { ResetDemo } from "@/features/demo/components/reset-demo";
import { demoTests } from "@/features/demo/lib/demo-books";
import { AddButton, useFiguresDialog } from "@/features/own-figures/components/add-figures";
import { Unreadable } from "@/features/own-figures/components/unreadable";
import { textsOf } from "@/features/own-figures/lib/fields";
import { BookProvider, useFigures } from "@/features/own-figures/lib/figures";
import { runsFrom } from "@/features/own-figures/lib/own-pages";
import { ROUTES } from "@/lib/constants/routes";
import { Alert, Button, SegmentedControl, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import { CompareRuns } from "./compare-runs";
import { RunTrades } from "./run-trades";
import { CompareSaved } from "./saved-compare";
import { SavedResults as SavedResultsPanels } from "./saved-results";
import { SavedTrades } from "./saved-trades";
import { TrustPanel } from "./trust-panel";
import { ENOUGH_TRADES, runningTotal, summarise } from "../lib/results";
import { GAPS, summary } from "../lib/runs";
import type { SavedResults } from "../lib/saved-results";
import type { Gap, OwnRun, RuleTest, TestRun } from "../lib/types";

const times = (count: number) =>
  count === 0 ? "Not looked at yet" : count === 1 ? "Looked at once" : `Looked at ${count} times`;

interface RunDetailProps {
  run: TestRun;
  gap: Gap;
  /** Opens one of the owner's own to change it. */
  onChange: (kind: "simulations" | "trades", id: string) => void;
}

function OwnDetails({ run, onChange }: { run: OwnRun; onChange: RunDetailProps["onChange"] }) {
  const { about, market, details, start } = run.own;
  return (
    <Panel
      note={market || undefined}
      order={2}
      title={run.rule}
      tools={
        <Button
          onClick={() => onChange("simulations", run.id)}
          radius="xl"
          size="xs"
          variant="light"
        >
          {details ? "Change details" : "Add details"}
        </Button>
      }
    >
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {about || "No rule written down yet."}
      </Text>
      {start === null ? null : (
        <Text c="dimmed" size="sm">
          Starts with {dollars(start)}
        </Text>
      )}
      {run.trades.length ? null : (
        <Text c="dimmed" size="sm">
          Add its trades to see how it did.
        </Text>
      )}
    </Panel>
  );
}

function RunDetail({ run, gap, onChange }: RunDetailProps) {
  const result = summarise(run.trades, gap);
  const { trades } = run;
  const named = (index: number) =>
    index === 0 ? "Before the first trade" : `Trade ${index}, ${fullDay(trades[index - 1].day)}`;

  if (run.own && !trades.length) return <OwnDetails onChange={onChange} run={run} />;

  return (
    <>
      {run.own ? <OwnDetails onChange={onChange} run={run} /> : null}
      <Panel
        note={
          run.own
            ? `From the trades you added, ${fullDay(trades[0].day)} to ${fullDay(trades[trades.length - 1].day)}.`
            : `Version ${run.version}, tested on ${run.symbol} ${run.kind} from ${fullDay(run.from)} to ${fullDay(run.to)}.`
        }
        order={2}
        title={run.own ? "How it did" : run.rule}
        tools={
          <Button
            onClick={() => openTab(ROUTES.TRADING, "trades")}
            radius="xl"
            size="xs"
            variant="light"
          >
            See every trade
          </Button>
        }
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
              note: run.own
                ? run.own.start
                  ? `${signedPercent((result.profit / run.own.start) * 100)} on ${dollars(run.own.start)}`
                  : undefined
                : run.kind === "options"
                  ? "An estimate"
                  : undefined,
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
          series={
            run.own
              ? [{ name: "Running total", values: runningTotal(trades, "narrow") }]
              : [
                  { name: "Narrow gap", values: runningTotal(trades, "narrow") },
                  { name: "Wide gap", values: runningTotal(trades, "wide"), plain: true },
                ]
          }
        />
      </Panel>

      {run.own ? null : (
        <TrustPanel
          runs={GAPS.map(({ value, label }) => ({
            name: label,
            profit: summarise(trades, value).profit,
          }))}
          trust={run.trust}
        />
      )}

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Panel order={3} title="From prices to profit">
          <Lines
            items={[
              { label: "Before costs", value: signedDollars(result.before) },
              ...(run.own
                ? []
                : [
                    {
                      label: `Gap between buying and selling, ${gap}`,
                      value: signedDollars(-result.gapCost),
                    },
                  ]),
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
        {run.own ? null : (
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
        )}
      </SimpleGrid>
    </>
  );
}

const FINAL_CHECK: Column<TestRun> = {
  name: "Final check",
  wide: true,
  show: (run) => (run.own ? null : times(run.finalCheck.uses)),
};

const SHOWN = [
  { value: "saved", label: "From the simulator" },
  { value: "own", label: "Added by you" },
];

/** Made-up test runs, with any simulations added in the demo first. */
export function DemoTesting({ runs }: { runs: RuleTest[] }) {
  return (
    <BookProvider value={demoTests}>
      <TestingPage demo={runs} />
    </BookProvider>
  );
}

interface TestingPageProps {
  /** Only in the demo account: the runs it starts with. */
  demo?: RuleTest[];
  /** On the owner's computer, what the simulator saved. */
  saved?: SavedResults | null;
}

/**
 * The owner's own simulations, or a word that there are none. On their own computer it's the
 * simulator's results, with a switch to their own.
 */
export function TestingPage({ demo, saved }: TestingPageProps) {
  const figures = useFigures();
  const { ask, dialog } = useFiguresDialog(["simulations", "trades"]);
  const added = figures ? runsFrom(figures) : [];
  const [shown, setShown] = useState("saved");
  const showsSaved = !!saved && !(added.length > 0 && shown === "own");
  const own = !demo && !showsSaved;
  const runs: TestRun[] = [...added, ...(demo ?? [])];

  const [asked, setPicked] = useState<string>();
  const picked = runs.some(({ id }) => id === asked) ? asked : runs[0]?.id;
  const [gap, setGap] = useState<Gap>("narrow");
  const run = runs.find(({ id }) => id === picked);
  const profit = (each: TestRun) => summarise(each.trades, gap).profit;

  const change = (kind: "simulations" | "trades", id: string) => {
    if (!figures) return;
    const found = figures[kind].find((each) => each.id === id);
    if (found) ask({ kind, id, texts: textsOf(kind, found as never) });
    // Its trades came first, so this gives their simulation its details
    else ask({ kind, texts: { name: run?.rule ?? "" } });
  };

  const head = (
    <PageHead
      source={
        demo
          ? null
          : showsSaved
            ? "the results saved on this computer"
            : added.length
              ? "what you’ve added"
              : undefined
      }
      title="Trading"
      tools={
        figures ? (
          <AddButton
            onClick={() =>
              ask(
                !showsSaved && run?.own
                  ? { kind: "trades", texts: { simulation: run?.rule ?? "" } }
                  : { kind: "simulations" },
              )
            }
          >
            {!showsSaved && run?.own ? "Add trades" : demo ? "Add a simulation" : "Add your own"}
          </AddButton>
        ) : null
      }
    >
      How your trading rules would have done on past prices. Nothing here places a real order.
    </PageHead>
  );
  if (saved && showsSaved) {
    return (
      <Stack gap="xl">
        {head}
        {added.length ? (
          <SegmentedControl
            aria-label="Which results"
            data={SHOWN}
            onChange={setShown}
            radius="xl"
            style={{ alignSelf: "start" }}
            value="saved"
          />
        ) : null}
        <SubPages
          label="Trading"
          page={ROUTES.TRADING}
          parts={{
            results: <SavedResultsPanels results={saved} />,
            compare: <CompareSaved tests={saved.tests} />,
            trades: <SavedTrades key={saved.open?.number} results={saved} />,
          }}
        />
        {dialog}
      </Stack>
    );
  }
  if (!figures) {
    return (
      <Stack gap="xl">
        {head}
        {demo ? <ResetDemo /> : null}
        <Unreadable />
      </Stack>
    );
  }
  if (!runs.length) {
    return (
      <Stack gap="xl">
        {head}
        <NothingYet title="No simulations yet">
          Add a simulation and its trades to see how it did. Results from the simulator show here
          when you run the app on your own computer.
        </NothingYet>
        {dialog}
      </Stack>
    );
  }

  const gapSwitch = own ? null : (
    <SegmentedControl
      aria-label="Assumed gap"
      data={GAPS}
      onChange={setGap}
      radius="xl"
      value={gap}
    />
  );
  const results = (
    <>
      <Panel
        note={
          own
            ? "Pick one to see its trades. Results come from the trades you add, because the app can’t run a simulation by itself yet."
            : "Pick a run to see how it got there. The gap is the assumed distance between the price to buy and the price to sell."
        }
        title={own ? "Your simulations" : "Test runs"}
        tools={gapSwitch}
      >
        <DataTable<TestRun>
          columns={[
            {
              name: "Rule",
              show: ({ rule }) => rule,
              sub: summary,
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
            ...(own ? [] : [FINAL_CHECK]),
          ]}
          empty="No runs yet. They’ll show here once a rule has been tested."
          id={({ id }) => id}
          label={own ? "Your simulations" : "Test runs"}
          onPick={({ id }) => setPicked(id)}
          picked={picked}
          rows={runs}
        />
      </Panel>

      {run ? <RunDetail gap={gap} onChange={change} run={run} /> : null}
    </>
  );

  return (
    <Stack gap="xl">
      {head}
      {demo ? <ResetDemo /> : null}
      {saved ? (
        <SegmentedControl
          aria-label="Which results"
          data={SHOWN}
          onChange={setShown}
          radius="xl"
          style={{ alignSelf: "start" }}
          value="own"
        />
      ) : null}

      <SubPages
        label="Trading"
        page={ROUTES.TRADING}
        parts={{
          results,
          compare: (
            <CompareRuns
              gap={gap}
              onPick={setPicked}
              picked={picked}
              runs={runs}
              tools={gapSwitch}
            />
          ),
          trades: (
            <RunTrades
              gap={gap}
              onChange={change}
              onPick={setPicked}
              run={run}
              runs={runs}
              tools={gapSwitch}
            />
          ),
        }}
      />
      {dialog}
    </Stack>
  );
}
