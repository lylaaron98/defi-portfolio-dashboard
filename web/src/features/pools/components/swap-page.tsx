"use client";

import { LineChart } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import {
  decimal,
  dollars,
  fullDay,
  percent,
  shortDollars,
  signedDollars,
  weekday,
  wholeDollars,
} from "@/lib/format";
import { ActionIcon, Alert, Grid, Group, NumberInput, Select, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconArrowsExchange } from "@tabler/icons-react";
import { useState } from "react";
import { NETWORK, pairOf, type Pool, swap } from "../lib/pools";

/** Trades from $100 to $1 million, evenly spaced by how many times bigger each one is. */
const SIZES = Array.from({ length: 81 }, (_, index) => 100 * 10 ** (index / 20));
const ROUND_SIZES = [20, 40, 60].map((index) => ({ index, text: shortDollars(SIZES[index]) }));
/** A trade that moves the price by more than this, in percent, gets a warning. */
const LARGE_IMPACT = 1;

export function SwapPage({ pools, source }: { pools: Pool[]; source: string | null }) {
  const tokens = [...new Set(pools.flatMap((pool) => pool.tokens))];
  const partners = (token: string) => [
    ...new Set(
      pools
        .filter((pool) => pool.tokens.includes(token))
        .map((pool) => pool.tokens.find((each) => each !== token)!),
    ),
  ];
  const [from, setFrom] = useState("ETH");
  const [to, setTo] = useState("USDC");
  const [paid, setPaid] = useState<number | string>(5);
  const [day, setDay] = useState(pools[0].days[pools[0].days.length - 1].day);

  const pay = Number(paid) || 0;
  const routes = pools
    .filter(({ tokens: pair }) => pair.includes(from) && pair.includes(to))
    .map((pool) => {
      const on = pool.days.find((each) => each.day === day) ?? pool.days[pool.days.length - 1];
      const [inPrice, outPrice] =
        pool.tokens[0] === from ? on.dollars : [on.dollars[1], on.dollars[0]];
      return { pool, on, inPrice, outPrice, id: pool.id, result: swap(pool, from, pay, on) };
    })
    .sort((a, b) => b.result.got - a.result.got);
  const [best] = routes;
  const { result, inPrice, outPrice } = best;
  const worth = result.got * outPrice;
  // Everything a trade of this size loses in the best pool, as a share of what was paid
  const lost = (size: number) => {
    const { poolFee, slip } = swap(best.pool, from, size / inPrice, best.on);
    return ((poolFee + slip + NETWORK.low) / size) * 100;
  };

  const pickFrom = (token: string) => {
    setFrom(token);
    if (!partners(token).includes(to)) setTo(partners(token)[0]);
  };

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Swap">
        What swapping one coin for another would have cost on a past day. Nothing here signs or
        sends anything.
      </PageHead>

      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Panel title="The swap">
            <NumberInput
              allowNegative={false}
              hideControls
              label="You pay"
              max={1_000_000_000}
              onChange={setPaid}
              radius="xl"
              size="lg"
              thousandSeparator=","
              value={paid}
            />
            <Group align="flex-end" gap="sm" wrap="nowrap">
              <Select
                allowDeselect={false}
                data={tokens}
                flex={1}
                label="From"
                onChange={(token) => token && pickFrom(token)}
                radius="xl"
                value={from}
              />
              <ActionIcon
                aria-label="Switch the two coins"
                mb={1}
                onClick={() => {
                  setFrom(to);
                  setTo(from);
                }}
                radius="xl"
                size={34}
                variant="light"
              >
                <IconArrowsExchange aria-hidden size={16} />
              </ActionIcon>
              <Select
                allowDeselect={false}
                data={partners(from)}
                flex={1}
                label="To"
                onChange={(token) => token && setTo(token)}
                radius="xl"
                value={to}
              />
            </Group>
            <Select
              allowDeselect={false}
              data={[...pools[0].days]
                .reverse()
                .map((each) => ({ value: each.day, label: weekday(each.day) }))}
              label="At prices from"
              onChange={(next) => next && setDay(next)}
              radius="xl"
              value={day}
            />
          </Panel>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Panel
            note={`An estimate, through the ${pairOf(best.pool)} pool that keeps ${percent(best.pool.fee)}.`}
            order={2}
            title="What you’d have got"
          >
            <Figures
              items={[
                {
                  label: `In ${to}`,
                  value: decimal(result.got, to === "USDC" ? 2 : 5),
                  note: `Worth ${dollars(worth)}`,
                },
                {
                  label: `One ${from} that day`,
                  value: dollars(inPrice),
                  note: fullDay(day),
                },
              ]}
            />
            {result.impact > LARGE_IMPACT ? (
              <Alert
                color="yellow"
                icon={<IconAlertTriangle aria-hidden />}
                radius="lg"
                title="A big trade for this pool"
                variant="light"
              >
                It would move the price {percent(result.impact, 1)} against you.
              </Alert>
            ) : null}
            <Lines
              items={[
                { label: "You pay", value: dollars(pay * inPrice) },
                { label: "Kept by the pool", value: signedDollars(-result.poolFee) },
                {
                  label: `Moving the price, ${percent(result.impact)}`,
                  value: signedDollars(-result.slip),
                },
                {
                  label: "Network fee, low to high",
                  value: `${signedDollars(-NETWORK.low)} to ${signedDollars(-NETWORK.high)}`,
                },
                {
                  label: "Left after everything",
                  value: `${dollars(worth - NETWORK.high)} to ${dollars(worth - NETWORK.low)}`,
                  total: true,
                },
              ]}
            />
          </Panel>
        </Grid.Col>
      </Grid>

      <Panel
        note={`The cost through the same pool, with a low network fee. Small trades feel the network fee, and big ones move the price.`}
        order={3}
        title="Cost by the size of the trade"
      >
        <LineChart
          at={(index) => `Swapping ${wholeDollars(SIZES[index])}`}
          axis={(value) => percent(value, 1)}
          dates={ROUND_SIZES}
          format={(value) => `${percent(value)} lost`}
          height={220}
          key={`${best.id} ${from} ${day}`}
          label="Part of the trade lost to costs, by its size"
          series={[{ name: "Cost", values: SIZES.map(lost) }]}
        />
      </Panel>

      <Panel order={4} title="Every pool with this pair">
        <DataTable
          columns={[
            {
              name: "Pool",
              show: ({ pool }) => pairOf(pool),
              sub: ({ pool }) => `${pool.exchange}, keeps ${percent(pool.fee)}`,
            },
            {
              name: "Money in the pool",
              number: true,
              show: ({ on }) => shortDollars(on.size),
            },
            {
              name: "Price moves",
              number: true,
              show: (route) => percent(route.result.impact),
            },
            {
              name: `You’d get, in ${to}`,
              number: true,
              show: (route) => decimal(route.result.got, to === "USDC" ? 2 : 5),
            },
          ]}
          id={({ id }) => id}
          label="Pools for this pair, best first"
          rows={routes}
        />
        <Text c="dimmed" size="xs">
          Best first, before network fees, which are the same for each.
        </Text>
      </Panel>
    </Stack>
  );
}
