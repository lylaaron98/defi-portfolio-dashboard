"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { Figures, Lines } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { fullDay, monthYear, percent, signedPercent, toneOf } from "@/lib/format";
import { SegmentedControl, SimpleGrid, Skeleton, Text, Title } from "@mantine/core";
import { useChart } from "../hooks/use-chart";
import { SYMBOLS } from "../lib/chart-data";
import {
  type DayMove,
  dayPrices,
  falls,
  gains,
  likelySplit,
  monthly,
  moves,
  usualMove,
} from "../lib/past";
import classes from "./history-panels.module.css";
import { SplitWarning } from "./split-warning";

const FEW = 5;

function Days({ title, rows }: { title: string; rows: DayMove[] }) {
  return (
    <section aria-label={title}>
      <Title mb={4} order={3} size="h5">
        {title}
      </Title>
      {rows.length ? (
        <Lines
          items={rows.map(({ day, change }) => ({
            label: fullDay(day),
            value: signedPercent(change),
            tone: toneOf(change),
          }))}
        />
      ) : (
        <Text c="dimmed" size="sm">
          None in this time.
        </Text>
      )}
    </section>
  );
}

interface HistoryPanelsProps {
  symbol: string;
  /** True when any US share can be looked up. */
  asks: boolean;
  onPick: (symbol: string) => void;
}

/** What two years of a share's prices show: its gains, falls, best and worst days, and months. */
export function HistoryPanels({ symbol, asks, onPick }: HistoryPanelsProps) {
  const { data, error } = useChart(symbol, "2y");
  const pick = (
    <SegmentedControl
      aria-label="Share"
      data={asks ? [...new Set<string>([...SYMBOLS, symbol])] : [...SYMBOLS]}
      onChange={onPick}
      radius="xl"
      value={symbol}
    />
  );
  const days = data ? dayPrices(data.bars) : [];

  if (days.length < 2) {
    return (
      <Panel title={`${symbol} gains`} tools={pick}>
        {data || error ? (
          <Text role="alert" size="sm">
            {error
              ? `No ${symbol} prices to show. ${error.message.replaceAll("`", "")}`
              : `${symbol} hasn’t enough past prices yet.`}
          </Text>
        ) : (
          <Skeleton height={300} radius="xl" />
        )}
      </Panel>
    );
  }

  const last = days[days.length - 1];
  const split = likelySplit(days);
  const { below, worst } = falls(days);
  const all = moves(days);
  const sorted = [...all].sort((a, b) => b.change - a.change);
  const up = (all.filter(({ change }) => change > 0).length / all.length) * 100;
  const months = monthly(days);

  return (
    <>
      <Panel
        note={`Up to the 16:00 price on ${fullDay(last.day)}. Dividends aren’t counted.`}
        title={`${symbol} gains`}
        tools={pick}
      >
        {split ? <SplitWarning move={split} symbol={symbol} /> : null}
        <Figures
          items={gains(days).map(({ name, from, change }) => ({
            label: name,
            value: signedPercent(change),
            note: `Since ${fullDay(from)}`,
            tone: toneOf(change),
          }))}
        />
      </Panel>

      <Panel
        note={
          worst
            ? `The worst was ${percent(worst.change)}, from ${fullDay(worst.from.day)} to ${fullDay(worst.to.day)}. ${
                worst.back
                  ? `It was back by ${fullDay(worst.back)}.`
                  : "It hasn’t been back to that price since."
              }`
            : "It never ended a day below an earlier one."
        }
        order={2}
        title="Falls from its highest price"
      >
        <LineChart
          at={(index) => fullDay(days[index].day)}
          axis={(value) => percent(value, 0)}
          dates={spread(days.length, (index) => fullDay(days[index].day))}
          format={(value) => percent(value)}
          height={220}
          key={symbol}
          label={`How far ${symbol} was below its highest price so far`}
          series={[{ name: symbol, values: below }]}
        />
      </Panel>

      <Panel
        note={`It moved ${percent(usualMove(all))} on a usual day, up or down, and ended higher on ${percent(up, 0)} of days.`}
        order={3}
        title="Best and worst days"
      >
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xl">
          <Days title="Best" rows={sorted.slice(0, FEW).filter(({ change }) => change > 0)} />
          <Days
            title="Worst"
            rows={sorted
              .slice(-FEW)
              .reverse()
              .filter(({ change }) => change < 0)}
          />
        </SimpleGrid>
      </Panel>

      {months.length ? (
        <Panel
          note="Each from the end of the month before. The latest one is so far."
          order={4}
          title="Month by month"
        >
          <ul className={classes.months}>
            {months.map(({ month, change }) => (
              <li data-tone={toneOf(change)} key={month}>
                <span>{monthYear(`${month}-01`)}</span>
                <b>{signedPercent(change, 1)}</b>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}
