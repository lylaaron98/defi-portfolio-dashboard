"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { fullDay, percent, signedPercent, toneOf } from "@/lib/format";
import { SegmentedControl, Skeleton, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { useChart } from "../hooks/use-chart";
import { SYMBOLS } from "../lib/chart-data";
import { dayPrices, falls, likelySplit, moves, together, usualMove } from "../lib/past";
import type { Share } from "../lib/shares";
import { ShareSearch } from "./share-search";
import { SplitWarning } from "./split-warning";

const RANGES = [
  { value: "1m", label: "1M" },
  { value: "6m", label: "6M" },
  { value: "1y", label: "1Y" },
  { value: "2y", label: "2Y" },
] as const;
const MOST_KNOWN = 5;

interface ComparePanelProps {
  symbol: string;
  /** True when any US share can be looked up. */
  asks: boolean;
  /** Shares to offer beside QQQ and SPY. */
  known: Share[];
}

/** Two shares on one chart, by how much each has changed since the same day. */
export function ComparePanel({ symbol, asks, known }: ComparePanelProps) {
  const [range, setRange] = useState<(typeof RANGES)[number]["value"]>("1y");
  const others = [...new Set<string>([...SYMBOLS, ...known.map((each) => each.symbol)])]
    .filter((each) => each !== symbol)
    .slice(0, MOST_KNOWN);
  const [other, setOther] = useState(others[0]);
  const charts = [useChart(symbol, range), useChart(other, range)];
  const [first, second] = charts.map(({ data }) => data);
  const names = [symbol, other];
  const failed = charts.findIndex(({ data, error }) => error && !data);
  const waiting = charts.some(({ isPlaceholderData }) => isPlaceholderData);

  let content = <Skeleton height={460} radius="xl" />;
  if (failed >= 0) {
    content = (
      <Text role="alert" size="sm">
        No {names[failed]} prices to show. {charts[failed].error?.message.replaceAll("`", "")}
      </Text>
    );
  } else if (first && second) {
    const pair = together(dayPrices(first.bars), dayPrices(second.bars));
    const { days, prices, changes, sameWay } = pair;
    content =
      days.length < 2 ? (
        <Text size="sm">These two have no days in common to compare.</Text>
      ) : (
        <Stack gap="lg" style={{ opacity: waiting ? 0.5 : 1, transition: "opacity 180ms ease" }}>
          {prices.map((all, index) => {
            const split = likelySplit(all);
            return split ? (
              <SplitWarning key={names[index]} move={split} symbol={names[index]} />
            ) : null;
          })}
          <LineChart
            at={(index) => fullDay(days[index])}
            axis={(value) => percent(value, 0)}
            dates={spread(days.length, (index) => fullDay(days[index]))}
            format={signedPercent}
            height={320}
            key={`${other} ${range} ${days.length}`}
            label={`Change in ${symbol} and ${other}`}
            levels={[{ name: "Start", value: 0 }]}
            series={names.map((name, index) => ({
              name,
              values: changes[index],
              plain: index === 1,
            }))}
          />
          <DataTable
            across={3}
            columns={[
              { name: "Share", show: ({ name }) => name },
              {
                name: "Change",
                number: true,
                show: ({ change }) => signedPercent(change),
                tone: ({ change }) => toneOf(change),
              },
              {
                name: "Worst fall",
                number: true,
                show: ({ worst }) => (worst ? percent(worst) : "None"),
              },
              { name: "Usual day", number: true, show: ({ usual }) => `±${percent(usual)}` },
            ]}
            id={({ name }) => name}
            label={`${symbol} and ${other} since ${fullDay(days[0])}`}
            rows={names.map((name, index) => ({
              name,
              change: changes[index][days.length - 1],
              worst: falls(prices[index]).worst?.change ?? 0,
              usual: usualMove(moves(prices[index])),
            }))}
          />
          <Text c="dimmed" size="sm" style={{ textWrap: "pretty" }}>
            Since the 16:00 price on {fullDay(days[0])}.
            {sameWay === null
              ? null
              : ` They ended the day the same way, both up or both down, on ${percent(sameWay, 0)} of days.`}{" "}
            Dividends aren’t counted.
          </Text>
        </Stack>
      );
  }

  return (
    <Panel
      note="Both start at zero, so you can see which gained more whatever each one costs."
      title={`${symbol} against ${other}`}
      tools={
        <SegmentedControl
          aria-label="How far back"
          data={[...RANGES]}
          onChange={setRange}
          radius="xl"
          value={range}
        />
      }
    >
      {asks ? (
        <Stack gap="sm">
          <SegmentedControl
            aria-label="Compare with"
            data={[...new Set([...others, other])]}
            onChange={setOther}
            radius="xl"
            style={{ alignSelf: "flex-start", maxWidth: "100%", overflowX: "auto" }}
            value={other}
          />
          <ShareSearch
            label={`Look up a share to compare with ${symbol}`}
            onPick={(share) => share.symbol !== symbol && setOther(share.symbol)}
          />
        </Stack>
      ) : null}
      {content}
    </Panel>
  );
}
