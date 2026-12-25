"use client";

import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { amount, dollars, fullDay, percent, shortDollars } from "@/lib/format";
import { Alert, Stack, Text, Title } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import { pairOf } from "../lib/pools";
import { daysStored, type RealPool, type RealPools } from "../lib/real-pools";
import { PoolHistory } from "./pool-history";

const latest = ({ days }: RealPool) => days[days.length - 1];
const feesOn = (pool: RealPool) => (latest(pool).volume * pool.fee) / 100;

/** Real pools, from trades stored on the owner's computer. */
export function RealPoolsPage({ pools, source, problem }: RealPools) {
  const [picked, setPicked] = useState(pools[0]?.id);
  const pool = pools.find(({ id }) => id === picked);

  return (
    <Stack gap="xl">
      <Stack className="arrive" gap={4}>
        <Title order={1}>Liquidity pools</Title>
        <Text c="dimmed" maw={680} size="sm" style={{ textWrap: "pretty" }}>
          What large pools trade and charge, from the trades stored on this computer.
          {source ? ` Figures from ${source}.` : null}
        </Text>
      </Stack>

      {problem ? (
        <Alert icon={<IconAlertTriangle />} title="Pool prices can’t be shown" variant="light">
          {problem}
        </Alert>
      ) : (
        <Panel
          note="Pick a pool to look closer. Each figure is for its last stored day, in UTC."
          order={2}
          title="Compare pools"
        >
          <DataTable<RealPool>
            columns={[
              {
                name: "Pool",
                show: pairOf,
                sub: ({ exchange, fee }) => `${exchange}, charges ${percent(fee)}`,
              },
              {
                name: "Price",
                number: true,
                by: (each) => latest(each).price,
                show: (each) => dollars(latest(each).price),
              },
              {
                name: "Traded",
                number: true,
                by: (each) => latest(each).volume,
                show: (each) => shortDollars(latest(each).volume),
              },
              {
                name: "Fees paid",
                number: true,
                by: feesOn,
                show: (each) => shortDollars(feesOn(each)),
              },
              {
                name: "Last day",
                number: true,
                wide: true,
                by: (each) => Date.parse(latest(each).day),
                show: (each) => fullDay(latest(each).day),
              },
            ]}
            id={({ id }) => id}
            label="Pools"
            onPick={({ id }) => setPicked(id)}
            picked={picked}
            rows={pools}
          />
        </Panel>
      )}

      {pool ? (
        <>
          <PoolHistory pool={pool} />
          <Panel order={3} title="About this pool">
            <Figures
              items={[
                { label: "Fee", value: percent(pool.fee), note: "Of every trade" },
                { label: "Type", value: pool.type[0].toUpperCase() + pool.type.slice(1) },
                {
                  label: "History stored",
                  value: `${amount(daysStored(pool))} ${daysStored(pool) === 1 ? "day" : "days"}`,
                  note: `${fullDay(pool.first.slice(0, 10))} to ${fullDay(pool.last.slice(0, 10))}`,
                },
                {
                  label: "Trades",
                  value: amount(latest(pool).trades),
                  note: `On ${fullDay(latest(pool).day)}`,
                },
              ]}
            />
            <Text c="dimmed" size="xs">
              Traders pay the fee. Not all of it has to reach the people who put money in the pool,
              because the exchange can keep a part. USDC and USDT count as one dollar each. The
              money in each pool isn’t stored yet, so what a position would earn can’t be worked out
              here.
            </Text>
          </Panel>
        </>
      ) : null}
    </Stack>
  );
}
