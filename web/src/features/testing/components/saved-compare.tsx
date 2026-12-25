"use client";

import { type Column, DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { amount } from "@/lib/format";
import { Group, Select, Text } from "@mantine/core";
import { useState } from "react";
import { GAP_NAMES, grouped, type SavedTest } from "../lib/saved-results";
import { VERDICTS } from "../lib/trust";
import { ESTIMATES, groupTitle, type Measure, MEASURES } from "./saved-results";

const nameOf = ({ number, rule }: SavedTest) => `Result ${number}, ${rule}`;
const choice = (test: SavedTest) => ({ value: String(test.number), label: nameOf(test) });

interface Row {
  name: string;
  show: (test: SavedTest) => string;
  tone?: (test: SavedTest) => ReturnType<NonNullable<Measure["tone"]>>;
}

/** Profit shows every gap that was tried. The rest are from the first, as in the list of results. */
function rowsFor({ runs }: SavedTest): Row[] {
  const [profit, ...rest] = MEASURES;
  const from = (measure: Measure, index: number, name = measure.name): Row => ({
    name,
    show: ({ runs: each }) => measure.show(each[index]),
    tone: ({ runs: each }) => measure.tone?.(each[index]),
  });
  return [
    ...runs.map(({ gap }, index) =>
      from(
        profit,
        index,
        runs.length > 1 ? `${profit.name}, ${GAP_NAMES[gap].toLowerCase()}` : undefined,
      ),
    ),
    { name: "How far to trust it", show: ({ trust }) => VERDICTS[trust.verdict].name },
    {
      name: "Trades",
      show: ({ runs: [run] }) => `${amount(run.trades)}${run.tooFew ? " (too few)" : ""}`,
    },
    ...rest.map((measure) => from(measure, 0)),
  ];
}

/** Two saved results side by side. Only ones tested in the same way are offered together. */
export function CompareSaved({ tests }: { tests: SavedTest[] }) {
  const groups = grouped(tests).filter((group) => group.length > 1);
  const [asked, setAsked] = useState<string[]>([]);
  const group =
    groups.find((each) => each.some(({ number }) => String(number) === asked[0])) ?? groups[0];
  if (!group) {
    return (
      <Panel title="Two results side by side">
        <Text size="sm">
          There’s nothing to compare yet. It takes two results from the same dates, prices, account
          and costs.
        </Text>
      </Panel>
    );
  }
  const find = (number: string | undefined) => group.find((test) => String(test.number) === number);
  const first = find(asked[0]) ?? group[0];
  const others = group.filter((test) => test !== first);
  const second = others.find((test) => test === find(asked[1])) ?? others[0];
  const { options } = first;

  return (
    <>
      <Group className="arrive" gap="sm">
        <Select
          allowDeselect={false}
          aria-label="First result"
          data={groups.map((each) => ({ group: groupTitle(each[0]), items: each.map(choice) }))}
          maw="100%"
          onChange={(number) =>
            number &&
            // Picking the other one swaps them
            setAsked([number, String((number === String(second.number) ? first : second).number)])
          }
          radius="xl"
          size="md"
          value={String(first.number)}
          w={320}
        />
        <Text c="dimmed" size="sm">
          against
        </Text>
        <Select
          allowDeselect={false}
          aria-label="Second result"
          data={others.map(choice)}
          maw="100%"
          onChange={(number) => number && setAsked([String(first.number), number])}
          radius="xl"
          size="md"
          value={String(second.number)}
          w={320}
        />
      </Group>
      <Panel
        note={`${groupTitle(first)}. Both were tested in the same way.${
          options ? ` ${ESTIMATES} Everything but the profit is with the narrow one.` : ""
        }`}
        title="Two results side by side"
      >
        <DataTable<Row>
          columns={[
            { name: "Measure", show: ({ name }) => name },
            ...[first, second].map(
              (test): Column<Row> => ({
                name: nameOf(test),
                number: true,
                show: ({ show }) => show(test),
                tone: ({ tone }) => tone?.(test),
              }),
            ),
          ]}
          id={({ name }) => name}
          label="Both results side by side"
          rows={rowsFor(first)}
        />
      </Panel>
    </>
  );
}
