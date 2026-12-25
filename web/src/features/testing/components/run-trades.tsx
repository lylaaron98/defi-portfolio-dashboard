"use client";

import { type Column, DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { ROUTES } from "@/lib/constants/routes";
import { amount, dollars, fullDay, signedDollars, toneOf } from "@/lib/format";
import { Anchor, Button, Group, SegmentedControl, Select, Text } from "@mantine/core";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { afterCosts, beforeCosts, BEST, spreadOf } from "../lib/results";
import { runChoice, when } from "../lib/runs";
import { VERDICTS } from "../lib/trust";
import type { Gap, RuleTest, TestRun, Trade } from "../lib/types";

const FIRST = 20;

const KINDS = ["All", "Won", "Lost"] as const;
type Kind = (typeof KINDS)[number];

const gapColumn = (gap: Gap): Column<Trade> => ({
  name: "Gap",
  number: true,
  wide: true,
  show: ({ gapCost }) => signedDollars(-gapCost[gap]),
});

const lookBack = (run: RuleTest): Column<Trade> => ({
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
});

type Change = (kind: "simulations" | "trades", id: string) => void;

const ownTrade = (onChange: Change): Column<Trade> => ({
  name: "Change",
  show: ({ id, name, day }) => (
    <Button
      aria-label={`Change ${name} on ${fullDay(day)}`}
      onClick={() => onChange("trades", id)}
      radius="xl"
      size="compact-sm"
      variant="light"
    >
      Change
    </Button>
  ),
});

interface RunTradesProps {
  runs: TestRun[];
  run: TestRun | undefined;
  gap: Gap;
  onPick: (id: string) => void;
  /** Opens one of the owner's own to change it. */
  onChange: Change;
  /** The switch between gaps, where there is one. */
  tools: ReactNode;
}

/** Every trade of one run, and whether its result rests on only a few of them. */
export function RunTrades({ runs, run, gap, onPick, onChange, tools }: RunTradesProps) {
  const [kind, setKind] = useState<Kind>("All");
  if (!run) return null;
  const { trades } = run;
  const result = (trade: Trade) => afterCosts(trade, gap);
  const shown = trades.filter((trade) => kind === "All" || (kind === "Won") === result(trade) > 0);
  const spread = trades.length ? spreadOf(trades, gap) : null;

  return (
    <>
      <Group className="arrive" gap="md">
        <Select
          allowDeselect={false}
          aria-label="Whose trades"
          data={runs.map(runChoice)}
          maw="100%"
          onChange={(id) => id && onPick(id)}
          radius="xl"
          size="md"
          value={run.id}
          w={340}
        />
        {tools}
      </Group>
      {spread ? (
        <Panel
          note={`A result that rests on a few big wins is easier to get by luck.${
            run.own ? "" : ` How far to trust this one: ${VERDICTS[run.trust.verdict].name}.`
          }`}
          title="What the result rests on"
        >
          <Figures
            items={[
              {
                label: `Without its best ${BEST}`,
                value:
                  spread.withoutBest === null ? "None left" : signedDollars(spread.withoutBest),
                tone: toneOf(spread.withoutBest ?? 0),
                note: "Profit from the rest",
              },
              {
                label: "Best trade",
                value: signedDollars(spread.best),
                tone: toneOf(spread.best),
              },
              {
                label: "Worst trade",
                value: signedDollars(spread.worst),
                tone: toneOf(spread.worst),
              },
              {
                label: "Most losses in a row",
                value: amount(spread.longestLosing),
                note: `of ${amount(trades.length)} trades`,
              },
            ]}
          />
        </Panel>
      ) : null}
      <Panel
        note={
          run.own
            ? "Each result is its price change, less its fees."
            : "Each result is its price change, less its gap and its fees. Replay opens that day."
        }
        order={2}
        title="Every trade"
        tools={
          trades.length ? (
            <SegmentedControl
              aria-label="Which trades"
              data={[...KINDS]}
              onChange={setKind}
              radius="xl"
              value={kind}
            />
          ) : null
        }
      >
        {kind === "All" ? null : (
          <Text c="dimmed" role="status" size="sm">
            {amount(shown.length)} of {amount(trades.length)} trades
          </Text>
        )}
        <DataTable<Trade>
          columns={[
            { name: "Trade", show: ({ name }) => name, sub: when },
            { name: "Bought", number: true, show: ({ bought }) => dollars(bought) },
            { name: "Sold", number: true, show: ({ sold }) => dollars(sold) },
            { name: "Shares", number: true, wide: true, show: ({ shares }) => amount(shares) },
            {
              name: "Before costs",
              number: true,
              by: beforeCosts,
              show: (trade) => signedDollars(beforeCosts(trade)),
            },
            ...(run.own ? [] : [gapColumn(gap)]),
            { name: "Fees", number: true, wide: true, show: ({ fees }) => signedDollars(-fees) },
            {
              name: "Result",
              number: true,
              by: result,
              show: (trade) => signedDollars(result(trade)),
              tone: (trade) => toneOf(result(trade)),
            },
            run.own ? ownTrade(onChange) : lookBack(run),
          ]}
          empty={trades.length ? "None of its trades did." : "Add its trades to see them here."}
          first={FIRST}
          id={({ id }) => id}
          key={run.id}
          label={`Trades by ${run.rule}`}
          rows={shown}
        />
      </Panel>
    </>
  );
}
