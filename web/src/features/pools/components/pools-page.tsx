"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import {
  amount,
  cents,
  dollars,
  fullDay,
  percent,
  shortDay,
  shortDollars,
  signedDollars,
  signedPercent,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { NumberInput, SegmentedControl, SimpleGrid, Slider, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { impermanentLoss, pairOf, type Pool, position, today, yearlyFees } from "../lib/pools";

/** The first token's price change, from halving to doubling. */
const CHANGES = Array.from({ length: 151 }, (_, index) => index - 50);

function History({ pool }: { pool: Pool }) {
  const [show, setShow] = useState("price");
  const [first, second] = pool.tokens;
  const price = show === "price";
  const inDollars = second === "USDC";
  const format = (value: number) =>
    !price ? dollars(value) : inDollars ? dollars(value) : `${amount(value, 3)} ${second}`;
  return (
    <Panel
      note={price ? `What one ${first} was worth in ${second}.` : "Everything traded each day."}
      order={3}
      title={`${pairOf(pool)}, last 30 days`}
      tools={
        <SegmentedControl
          aria-label="What to show"
          data={[
            { value: "price", label: "Price" },
            { value: "volume", label: "Volume" },
          ]}
          onChange={setShow}
          radius="xl"
          value={show}
        />
      }
    >
      <LineChart
        at={(index) => fullDay(pool.days[index].day)}
        axis={!price ? shortDollars : inDollars ? wholeDollars : (value) => amount(value, 2)}
        dates={spread(pool.days.length, (index) => shortDay(pool.days[index].day))}
        format={format}
        height={240}
        key={`${pool.id} ${show}`}
        label={`${pairOf(pool)} ${show}`}
        series={[
          {
            name: price ? "Price" : "Volume",
            values: pool.days.map((day) => (price ? day.price : day.volume)),
          },
        ]}
      />
    </Panel>
  );
}

function Estimate({ pool }: { pool: Pool }) {
  const [deposit, setDeposit] = useState<number | string>(2000);
  const [days, setDays] = useState("90");
  const [change, setChange] = useState(50);
  const [first, second] = pool.tokens;
  const base = { deposit: Number(deposit) || 0, days: Number(days) };
  const at = (network: "low" | "high") => position(pool, { ...base, change, network });
  const [low, high] = [at("low"), at("high")];
  type Result = typeof low;
  const row = (name: string, sub: string, show: (result: Result) => string, tone?: boolean) => ({
    name,
    sub,
    low: show(low),
    high: show(high),
    tones: tone ? { low: toneOf(low.against), high: toneOf(high.against) } : undefined,
  });

  return (
    <Panel
      note="An estimate for a simple pool that spreads its money across every price, at today’s pace of trading."
      order={4}
      title="Would a position beat holding?"
    >
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg">
        <NumberInput
          allowNegative={false}
          hideControls
          label="Deposit in dollars"
          max={1_000_000}
          onChange={setDeposit}
          prefix="$"
          radius="xl"
          thousandSeparator=","
          value={deposit}
        />
        <Stack gap={4}>
          <Text fw={500} size="sm">
            How long
          </Text>
          <SegmentedControl
            aria-label="How long"
            data={[
              { value: "30", label: "30 days" },
              { value: "90", label: "90 days" },
              { value: "365", label: "1 year" },
            ]}
            onChange={setDays}
            radius="xl"
            value={days}
          />
        </Stack>
      </SimpleGrid>
      <div>
        <Text fw={500} mb="xs" size="sm">
          {change === 0
            ? `${first} keeps its price in ${second}`
            : `${first} ${change < 0 ? "falls" : "rises"} ${percent(Math.abs(change), 0)} against ${second}`}
        </Text>
        <Slider
          label={(value) => signedPercent(value, 0)}
          marks={[-50, 0, 50, 100].map((value) => ({ value, label: signedPercent(value, 0) }))}
          max={100}
          mb="lg"
          min={-50}
          styles={{ bar: { display: "none" } }}
          mx={14}
          onChange={setChange}
          thumbLabel={`Change in the price of ${first}, in percent`}
          thumbSize={20}
          value={change}
        />
      </div>
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="xl">
        <DataTable
          columns={[
            { name: "", show: ({ name }) => name, sub: ({ sub }) => sub },
            {
              name: "Low network fee",
              number: true,
              show: (each) => each.low,
              tone: ({ tones }) => tones?.low,
            },
            {
              name: "High network fee",
              number: true,
              show: (each) => each.high,
              tone: ({ tones }) => tones?.high,
            },
          ]}
          id={({ name }) => name}
          label="The estimate at two network fees"
          rows={[
            row("Just holding", "Half in each token", ({ holding }) => dollars(holding)),
            row("Fees earned", "Your share of what traders pay", ({ fees }) => signedDollars(fees)),
            row(
              "Impermanent loss",
              `${percent(impermanentLoss(change))} of what holding is worth`,
              ({ loss }) => signedDollars(loss),
            ),
            row("Network costs", "Going in and coming out", ({ costs }) => signedDollars(-costs)),
            row("The position", "What you’d end with", ({ worth }) => dollars(worth)),
            row(
              "Against holding",
              "Above zero, the pool did better",
              ({ against }) => signedDollars(against),
              true,
            ),
          ]}
        />
        <LineChart
          at={(index) => `${first} ${signedPercent(CHANGES[index], 0)}`}
          axis={(value) => percent(value, 1)}
          dates={spread(CHANGES.length, (index) => signedPercent(CHANGES[index], 0))}
          format={percent}
          height={260}
          label={`Impermanent loss by the change in ${first}’s price`}
          series={[{ name: "Impermanent loss", values: CHANGES.map(impermanentLoss) }]}
        />
      </SimpleGrid>
      <Text c="dimmed" size="xs">
        The chart shows impermanent loss for each price change, before any fees earned.
      </Text>
    </Panel>
  );
}

export function PoolsPage({ pools, source }: { pools: Pool[]; source: string | null }) {
  const [picked, setPicked] = useState(pools[0]?.id);
  const pool = pools.find(({ id }) => id === picked);
  const positions = pools.flatMap((each) =>
    each.position ? [{ ...each.position, name: pairOf(each) }] : [],
  );

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Liquidity pools">
        What pools trade and charge, and whether joining one would have beaten simply holding.
      </PageHead>

      {positions.map(({ name, worth, paid, fees, day }) => (
        <Panel key={name} title={`Your ${name} position`}>
          <Figures
            items={[
              { label: "Worth now", value: dollars(worth), note: "With its fees" },
              { label: "Put in", value: dollars(paid), note: fullDay(day) },
              { label: "Fees earned", value: signedDollars(fees) },
              {
                label: "Result",
                value: signedDollars(cents(worth - paid)),
                tone: toneOf(worth - paid),
                note: signedPercent((worth / paid - 1) * 100),
              },
            ]}
          />
        </Panel>
      ))}

      <Panel
        note="Pick a pool to look closer. Fees a year supposes every day is like today."
        order={2}
        title="Compare pools"
      >
        <DataTable<Pool>
          columns={[
            {
              name: "Pool",
              show: pairOf,
              sub: ({ exchange, fee }) => `${exchange}, keeps ${percent(fee)}`,
            },
            {
              name: "Traded today",
              number: true,
              by: (each) => today(each).volume,
              show: (each) => shortDollars(today(each).volume),
            },
            {
              name: "Money in the pool",
              number: true,
              by: (each) => today(each).size,
              show: (each) => shortDollars(today(each).size),
            },
            {
              name: "Fees today",
              number: true,
              wide: true,
              by: (each) => today(each).volume * each.fee,
              show: (each) => shortDollars((today(each).volume * each.fee) / 100),
            },
            {
              name: "Fees a year",
              number: true,
              by: (each) => yearlyFees(each),
              show: (each) => percent(yearlyFees(each), 1),
            },
          ]}
          id={({ id }) => id}
          label="Pools"
          onPick={({ id }) => setPicked(id)}
          picked={picked}
          rows={pools}
        />
      </Panel>

      {pool ? (
        <>
          <History pool={pool} />
          <Estimate pool={pool} />
        </>
      ) : null}
    </Stack>
  );
}
