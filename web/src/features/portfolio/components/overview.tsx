"use client";

import { ShareList } from "@/components/charts/share-list";
import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { RateNote } from "@/features/money/components/rate-note";
import { CURRENCIES } from "@/features/money/lib/currencies";
import { money, signedMoney } from "@/features/money/lib/show";
import { groupsOf, sumOf, type Warning, warningsOf } from "@/features/money/lib/total";
import { cents, fullDay, signedPercent, toneOf } from "@/lib/format";
import { Button, Grid, Group, SegmentedControl, Stack, Text } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { dayChange, type Holding, worth } from "../lib/holdings";
import type { Shared } from "./portfolio-page";

const GROUPS = {
  Kind: (holding: Holding) => holding.place,
  Account: (holding: Holding) => holding.account || "Not named",
  Currency: (holding: Holding) => CURRENCIES[holding.currency].name,
};
type Grouping = keyof typeof GROUPS;

const FIRST_WARNINGS = 6;

const counted = (count: number) => `${count} ${count === 1 ? "holding" : "holdings"}`;

export function leftOut({ noPrice, noRate }: { noPrice: number; noRate: number }) {
  const reasons = [
    noPrice ? `${counted(noPrice)} with no known price` : "",
    noRate ? `${counted(noRate)} with no exchange rate` : "",
  ].filter(Boolean);
  return reasons.length ? `Leaves out ${reasons.join(" and ")}` : undefined;
}

export function Overview({ holdings, lines, currency, answer, today, gain, onChange }: Shared) {
  const [by, setBy] = useState<Grouping>("Kind");
  const sum = sumOf(lines);
  // Only samples know yesterday's prices so far
  const moved = lines.flatMap(({ holding, value }) => {
    const [change, own] = [dayChange(holding), worth(holding)];
    return change === null || !own || value === null ? [] : [change * (value / own)];
  });
  const day = cents(moved.reduce((all, each) => all + each, 0));

  return (
    <>
      <Panel title="Everything together">
        <Figures
          items={[
            {
              label: `Total in ${CURRENCIES[currency].name}`,
              value: sum.total === null ? "Unknown" : money(sum.total, currency),
              note: leftOut(sum),
            },
            ...(sum.owed
              ? [
                  { label: "You have", value: money(sum.owned, currency) },
                  { label: "You owe", value: money(sum.owed, currency) },
                ]
              : []),
            ...(gain ? [gain] : []),
            ...(moved.length && sum.total !== null
              ? [
                  {
                    label: "Since yesterday",
                    value: signedMoney(day, currency),
                    tone: toneOf(day),
                    note: signedPercent((day / (sum.total - day)) * 100),
                  },
                ]
              : []),
          ]}
        />
        <RateNote answer={answer} currency={currency} />
      </Panel>
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Panel
            order={2}
            title="Where it is"
            tools={
              <SegmentedControl
                aria-label="Split the total by"
                data={Object.keys(GROUPS)}
                onChange={(next) => setBy(next as Grouping)}
                radius="xl"
                value={by}
              />
            }
          >
            <ShareList
              parts={groupsOf(lines, GROUPS[by])}
              show={(value) => money(value, currency)}
            />
          </Panel>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Panel
            note="Prices count as old after a week, and balances after 35 days."
            order={3}
            title="Worth checking"
          >
            <Warnings onChange={onChange} warnings={warningsOf(holdings, today)} />
          </Panel>
        </Grid.Col>
      </Grid>
    </>
  );
}

function Warnings({
  warnings,
  onChange,
}: {
  warnings: Warning[];
  onChange?: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  if (!warnings.length) {
    return <Text size="sm">Every holding has a price and a recent date.</Text>;
  }
  const words = ({ kind, holding, days, also }: Warning): ReactNode =>
    kind === "twice"
      ? `Typed in, and also read from your ${also}, so it may be counted twice. If it is, remove the one you typed.`
      : kind === "no price"
        ? "No price, so it isn’t in the total"
        : kind === "no date"
          ? "In the total, but nothing says how old its price is"
          : `In the total, but from ${fullDay(holding.asOf)}, ${days} days ago`;
  return (
    <Stack gap="md">
      {(all ? warnings : warnings.slice(0, FIRST_WARNINGS)).map((warning) => {
        const { id, name, read } = warning.holding;
        return (
          <Group gap="sm" justify="space-between" key={`${id} ${warning.kind}`} wrap="nowrap">
            <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              <Text fw={600}>{name}</Text>
              <Text c="dimmed" size="sm">
                {words(warning)}
              </Text>
            </div>
            {onChange && !read ? (
              <Button
                aria-label={`Update ${name}`}
                onClick={() => onChange(id)}
                radius="xl"
                size="compact-sm"
                style={{ flex: "none" }}
                variant="light"
              >
                Update
              </Button>
            ) : null}
          </Group>
        );
      })}
      {warnings.length > FIRST_WARNINGS ? (
        <Button
          onClick={() => setAll(!all)}
          radius="xl"
          size="xs"
          style={{ alignSelf: "flex-start" }}
          variant="light"
        >
          {all ? `Show the first ${FIRST_WARNINGS}` : `Show all ${warnings.length}`}
        </Button>
      ) : null}
    </Stack>
  );
}
