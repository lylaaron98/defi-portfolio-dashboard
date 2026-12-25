"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { NothingYet } from "@/features/demo/components/nothing-yet";
import { demoTests } from "@/features/demo/lib/demo-books";
import { Unreadable } from "@/features/own-figures/components/unreadable";
import { BookProvider, sameName } from "@/features/own-figures/lib/figures";
import { runsFrom } from "@/features/own-figures/lib/own-pages";
import { SYMBOLS } from "@/features/prices/lib/chart-data";
import { dailyTotals, ENOUGH_TRADES, summarise } from "@/features/testing/lib/results";
import type { Trade } from "@/features/testing/lib/types";
import { ROUTES } from "@/lib/constants/routes";
import { tabAddress } from "@/lib/constants/tabs";
import {
  amount,
  fullDay,
  percent,
  shortDay,
  signedDollars,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { Anchor, Button, Text } from "@mantine/core";
import Link from "next/link";
import { practiceDays, PRACTICE } from "../lib/practice";

function Record({ trades }: { trades: Trade[] }) {
  const result = summarise(trades, "narrow");
  const { days, totals } = dailyTotals([trades], "narrow");
  const practised = practiceDays(trades);

  return (
    <>
      <Panel
        note={`Practice on past days, after costs. ${
          result.tooFew
            ? `With fewer than ${ENOUGH_TRADES} trades, luck explains it as well as skill does.`
            : "You may have known how some of these days went, so it isn’t a sign of what comes next."
        }`}
        title="How your practice is going"
        tools={
          <Button
            component={Link}
            href={tabAddress(ROUTES.TRADING, "trades")}
            radius="xl"
            size="xs"
            variant="light"
          >
            See every trade
          </Button>
        }
      >
        <Figures
          items={[
            {
              label: "Result so far",
              value: signedDollars(result.profit),
              tone: toneOf(result.profit),
              note: "After costs",
            },
            {
              label: "Trades won",
              value: percent(result.winRate, 0),
              note: `of ${amount(result.trades)}`,
            },
            { label: "Average gain", value: signedDollars(result.averageGain) },
            { label: "Average loss", value: signedDollars(result.averageLoss) },
            {
              label: "Days practised",
              value: amount(days.length),
              note: `${amount(practised.filter((day) => day.result > 0).length)} made money`,
            },
          ]}
        />
        <LineChart
          at={(index) => (index ? fullDay(days[index - 1]) : "Before the first day")}
          axis={wholeDollars}
          dates={spread(days.length + 1, (index) => shortDay(days[Math.max(index - 1, 0)]))}
          format={signedDollars}
          label="Practice total by the day that was replayed"
          levels={[{ name: "Break even", value: 0 }]}
          series={[{ name: "Total", values: totals[0] }]}
        />
      </Panel>
      <Panel note="Newest first. Replay opens the day again." order={2} title="Day by day">
        <DataTable<(typeof practised)[number]>
          columns={[
            { name: "Day", show: ({ day }) => fullDay(day), sub: ({ name }) => name },
            {
              name: "Trades",
              number: true,
              by: (each) => each.trades,
              show: (each) => each.trades,
            },
            { name: "Won", number: true, by: ({ won }) => won, show: ({ won }) => won },
            {
              name: "Result",
              number: true,
              by: (each) => each.result,
              show: (each) => signedDollars(each.result),
              tone: (each) => toneOf(each.result),
            },
            {
              name: "Look back",
              show: ({ day, name }) =>
                // A trade can be renamed on Trading to something that has no replay
                (SYMBOLS as readonly string[]).includes(name) ? (
                  <Anchor
                    c="var(--app-accent)"
                    component={Link}
                    href={`${ROUTES.REPLAY}?symbol=${name}&day=${day}`}
                    prefetch={false}
                    size="sm"
                    underline="always"
                  >
                    Replay
                    <span className="only-heard">
                      {" "}
                      {name} on {fullDay(day)}
                    </span>
                  </Anchor>
                ) : null,
            },
          ]}
          first={10}
          id={({ day, name }) => `${day} ${name}`}
          label="Days you practised"
          rows={practised}
        />
      </Panel>
    </>
  );
}

/** What the practice trades kept in the demo came to. The real account keeps none. */
export function PracticeRecord({ demo }: { demo: boolean }) {
  const figures = demoTests.use();
  if (!demo) {
    return (
      <NothingYet title="Practice is kept in the demo">
        These trades use made-up money, so the Real account doesn’t keep them. Practise in the demo
        to build up a record.
      </NothingYet>
    );
  }
  if (!figures) {
    return (
      <BookProvider value={demoTests}>
        <Unreadable />
      </BookProvider>
    );
  }
  const trades = runsFrom(figures).find(({ rule }) => sameName(rule, PRACTICE))?.trades;
  if (!trades?.length) {
    return (
      <Panel title="No practice kept yet">
        <Text maw={620} size="sm">
          Buy and sell on a day in Replay, then choose Keep in demo. Each day you keep adds to your
          record here.
        </Text>
      </Panel>
    );
  }
  return <Record trades={trades} />;
}
