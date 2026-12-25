"use client";

import { ShareList } from "@/components/charts/share-list";
import { Figures, Lines } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { CURRENCIES } from "@/features/money/lib/currencies";
import { money, signedMoney } from "@/features/money/lib/show";
import { groupsOf, riskOf, sumOf } from "@/features/money/lib/total";
import { percent, toneOf } from "@/lib/format";
import { Grid, Text } from "@mantine/core";
import { leftOut } from "./overview";
import type { Shared } from "./portfolio-page";

const MOVES = [5, 10];
const BIGGEST = 8;

/** Where one thing going wrong would hurt most. Facts about today, not a forecast. */
export function Risk({ lines, currency }: Shared) {
  const sum = sumOf(lines);
  const { biggest, abroad, owedShare } = riskOf(lines, currency);
  const invested = lines.filter(
    ({ holding }) => holding.place !== "Cash" && holding.place !== "Loans",
  );
  const { name: home } = CURRENCIES[currency];

  return (
    <>
      <Panel
        note="These describe what you hold today. They don’t say what prices will do."
        title="Where your risk sits"
      >
        <Figures
          items={[
            {
              label: "Your biggest holding",
              value: biggest ? `${biggest.name}, ${percent(biggest.share, 1)}` : "None",
              note: biggest
                ? `${money(biggest.value, currency)} of what you have${
                    biggest.places > 1 ? `, across ${biggest.places} accounts` : ""
                  }`
                : "Cash and loans aren’t counted here",
            },
            {
              label: "In other currencies",
              value: money(abroad, currency),
              note: "After taking off what you owe in them",
            },
            {
              label: "What you owe",
              value: owedShare === null ? "Unknown" : percent(owedShare, 1),
              note: "As a share of what you have",
            },
          ]}
        />
        {leftOut(sum) ? (
          <Text c="dimmed" size="sm">
            {leftOut(sum)}.
          </Text>
        ) : null}
      </Panel>
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Panel
            note="The same name in two accounts is added up. Each percentage is of everything you have, cash included."
            order={2}
            title="Biggest holdings"
          >
            {invested.some(({ value }) => value !== null) ? (
              <ShareList
                parts={topOf(groupsOf(invested, ({ name }) => name))}
                show={(value) => money(value, currency)}
                whole={sum.owned}
              />
            ) : (
              <Text size="sm">Nothing here has a value yet.</Text>
            )}
          </Panel>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Panel
            note={`If every other currency fell against ${home} and no price changed. Coins count as the currency they’re priced in.`}
            order={3}
            title="If exchange rates move"
          >
            <Lines
              items={MOVES.map((move) => ({
                label: `A ${move}% fall`,
                value: signedMoney((-abroad * move) / 100, currency),
                tone: toneOf((-abroad * move) / 100),
              }))}
            />
            <Text c="dimmed" size="sm">
              An option counts here as what it’s worth today. It can gain or lose far more than its
              share does.
            </Text>
          </Panel>
        </Grid.Col>
      </Grid>
    </>
  );
}

function topOf(groups: { name: string; value: number }[]) {
  const rest = groups.slice(BIGGEST);
  return rest.length > 1
    ? [
        ...groups.slice(0, BIGGEST),
        {
          name: `${rest.length} others`,
          value: rest.reduce((sum, { value }) => sum + value, 0),
        },
      ]
    : groups;
}
