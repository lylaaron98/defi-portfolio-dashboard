"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import {
  cents,
  dollars,
  fullDay,
  percent,
  shortDay,
  shortDollars,
  signedDollars,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { Grid, NumberInput, SegmentedControl, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { growth, type Vault } from "../lib/vaults";

const wait = (days: number) => (days === 0 ? "None" : days === 1 ? "1 day" : `${days} days`);

function Estimate({ vault }: { vault: Vault }) {
  const [deposit, setDeposit] = useState<number | string>(1000);
  const [months, setMonths] = useState("12");
  const values = growth(Number(deposit) || 0, vault.rate, Number(months));
  const end = values[values.length - 1];
  return (
    <Panel
      note="An estimate. It supposes the rate never changes, which it will, and leaves out network fees."
      order={3}
      title="What a deposit could earn"
    >
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, sm: 5 }}>
          <Stack>
            <NumberInput
              allowNegative={false}
              hideControls
              label="Deposit in dollars"
              max={10_000_000}
              onChange={setDeposit}
              prefix="$"
              radius="xl"
              thousandSeparator=","
              value={deposit}
            />
            <SegmentedControl
              aria-label="How long"
              data={[
                { value: "6", label: "6 months" },
                { value: "12", label: "1 year" },
                { value: "36", label: "3 years" },
              ]}
              onChange={setMonths}
              radius="xl"
              value={months}
            />
            <Lines
              items={[
                { label: "Rate a year", value: percent(vault.rate, 1) },
                { label: "Earned", value: signedDollars(cents(end - values[0])) },
                { label: "Worth at the end", value: dollars(end), total: true },
              ]}
            />
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 7 }}>
          <LineChart
            at={(index) => (index === 0 ? "At the start" : `After ${index} months`)}
            axis={wholeDollars}
            dates={spread(values.length, (index) => `${index} mo`, 4)}
            format={dollars}
            height={200}
            key={months}
            label="Estimated worth each month"
            series={[{ name: "Worth", values }]}
          />
        </Grid.Col>
      </Grid>
    </Panel>
  );
}

export function VaultsPage({ vaults, source }: { vaults: Vault[]; source: string | null }) {
  const [picked, setPicked] = useState(vaults[0]?.id);
  const vault = vaults.find(({ id }) => id === picked);
  const deposits = vaults.flatMap(({ deposit }) => (deposit ? [deposit] : []));
  const worth = cents(deposits.reduce((sum, each) => sum + each.worth, 0));
  const paid = cents(deposits.reduce((sum, each) => sum + each.paid, 0));
  const history = deposits.length
    ? deposits[0].history.map((_, index) =>
        cents(deposits.reduce((sum, each) => sum + each.history[index], 0)),
      )
    : [];
  const dayOf = (index: number) =>
    new Date(Date.parse(deposits[0].day) + index * 86_400_000).toISOString().slice(0, 10);

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Vaults">
        Deposits that a program puts to work for you, what they’ve earned, and what could go wrong.
      </PageHead>

      <Panel title="Your deposits">
        <Figures
          items={[
            { label: "Worth now", value: dollars(worth) },
            { label: "Put in", value: dollars(paid) },
            {
              label: "Earned",
              value: signedDollars(worth - paid),
              tone: toneOf(worth - paid),
              note: deposits.length ? `Since ${fullDay(deposits[0].day)}` : undefined,
            },
          ]}
        />
        {deposits.length ? (
          <LineChart
            at={(index) => fullDay(dayOf(index))}
            axis={wholeDollars}
            dates={spread(history.length, (index) => shortDay(dayOf(index)))}
            format={dollars}
            height={220}
            label="Worth of your deposits"
            series={[{ name: "Worth", values: history }]}
          />
        ) : null}
      </Panel>

      <Panel
        note="A high rate usually pays for a risk. Pick a vault to see what it does."
        order={2}
        title="Compare vaults"
      >
        <DataTable<Vault>
          columns={[
            { name: "Vault", show: ({ name }) => name, sub: ({ token }) => `Holds ${token}` },
            {
              name: "Last year’s rate",
              number: true,
              by: ({ rate }) => rate,
              show: ({ rate }) => percent(rate, 1),
            },
            {
              name: "Your deposit",
              number: true,
              by: ({ deposit }) => deposit?.worth ?? 0,
              show: ({ deposit }) => (deposit ? dollars(deposit.worth) : "None"),
            },
            {
              name: "Everyone’s deposits",
              number: true,
              by: ({ size }) => size,
              show: ({ size }) => shortDollars(size),
            },
            { name: "Wait to withdraw", number: true, show: (each) => wait(each.wait) },
          ]}
          id={({ id }) => id}
          label="Vaults"
          onPick={({ id }) => setPicked(id)}
          picked={picked}
          rows={vaults}
        />
      </Panel>

      {vault ? (
        <Grid gap="lg">
          <Grid.Col span={{ base: 12, lg: 4 }}>
            <Panel order={3} title={vault.name}>
              <div>
                <Text fw={700} size="sm">
                  What it does
                </Text>
                <Text size="sm">{vault.does}</Text>
              </div>
              <div>
                <Text fw={700} size="sm">
                  What could go wrong
                </Text>
                <Text size="sm">{vault.risk} A fault in its code could lose everything in it.</Text>
              </div>
            </Panel>
          </Grid.Col>
          <Grid.Col span={{ base: 12, lg: 8 }}>
            <Estimate vault={vault} />
          </Grid.Col>
        </Grid>
      ) : null}
    </Stack>
  );
}
