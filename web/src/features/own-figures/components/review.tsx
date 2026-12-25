"use client";

import { DataTable } from "@/components/page/data-table";
import { fullDay } from "@/lib/format";
import { Alert, Button, SegmentedControl, Stack, Text } from "@mantine/core";
import { useState } from "react";
import {
  dateFields,
  type DayOrder,
  type Field,
  FIELDS,
  type Kind,
  type Kinds,
  orderOf,
  readRow,
  type Texts,
  textsOf,
} from "../lib/fields";
import { useBook } from "../lib/figures";
import { NOT_SAVED } from "./entry-form";

export interface Line {
  line: number;
  texts: Texts;
}

const MOST_PROBLEMS = 8;
const counted = (count: number, kind: Kind) => `${count} ${count === 1 ? kind.slice(0, -1) : kind}`;

const shownAlone = ({ input, required }: Field) => required || input === "number";

const restOf = (kind: Kind, value: Kinds[Kind]) => {
  const texts = textsOf(kind, value as never);
  return FIELDS[kind]
    .filter((field) => !shownAlone(field) && texts[field.key])
    .map(({ key, label }) => `${label}: ${texts[key]}`)
    .join(". ");
};

/** Shows what was understood before any of it is saved. */
export function Review({ kind, lines, onDone }: { kind: Kind; lines: Line[]; onDone: () => void }) {
  const book = useBook();
  const figures = book.use();
  const days = lines.flatMap(({ texts }) => dateFields(kind).map(({ key }) => texts[key] ?? ""));
  const settled = orderOf(days);
  const [picked, setPicked] = useState<DayOrder | null>(null);
  const [instead, setInstead] = useState("no");
  const [failed, setFailed] = useState(false);

  const order = settled === "none" ? undefined : (settled ?? picked ?? undefined);
  const unsure = settled === null;
  const example = unsure ? days.find((day) => orderOf([day]) === null) : undefined;
  const either = (each: DayOrder) => {
    const answer = dateFields(kind)[0].read(example ?? "", each);
    return "value" in answer ? fullDay(String(answer.value)) : each;
  };

  const good: { line: number; value: Kinds[Kind] }[] = [];
  const bad: { line: number; text: string }[] = [];
  for (const { line, texts } of lines) {
    const answer = readRow(kind, texts, order);
    if (answer.problems) {
      const text = FIELDS[kind]
        .filter(({ key }) => answer.problems[key])
        .map(({ key, label }) => `${label} ${answer.problems[key]}`)
        .join(". ");
      bad.push({ line, text });
    } else good.push({ line, value: answer.value });
  }

  const before = figures?.[kind] ?? [];
  const words = (value: Kinds[Kind]) => JSON.stringify(textsOf(kind, value as never));
  const had = new Set(before.map(words));
  const again = good.filter(({ value }) => had.has(words(value))).length;

  if (unsure && !picked) {
    return (
      <Stack gap="sm">
        <Text fw={600}>Which date is {example}?</Text>
        <Text c="dimmed" size="sm">
          Every date in this file could be read two ways.
        </Text>
        <Button.Group>
          {(["day first", "month first"] as const).map((each) => (
            <Button key={each} onClick={() => setPicked(each)} variant="default">
              {either(each)}
            </Button>
          ))}
        </Button.Group>
      </Stack>
    );
  }

  return (
    <Stack gap="md">
      {bad.length ? (
        <Alert
          color="yellow"
          radius="lg"
          title={`${bad.length === 1 ? "1 line" : `${bad.length} lines`} can’t be used yet`}
          variant="light"
        >
          <ul style={{ margin: 0, paddingInlineStart: 18 }}>
            {bad.slice(0, MOST_PROBLEMS).map(({ line, text }) => (
              <li key={line}>
                Line {line}: {text}
              </li>
            ))}
          </ul>
          {bad.length > MOST_PROBLEMS ? `And ${bad.length - MOST_PROBLEMS} more.` : null}
        </Alert>
      ) : null}
      {good.length ? (
        <DataTable
          columns={FIELDS[kind].filter(shownAlone).map(({ key, label, input }, column) => ({
            name: label.replace(" in US dollars", ""),
            number: input === "number",
            // The rest of the line goes under its name, so nothing is saved unseen
            sub: column ? undefined : ({ value }: (typeof good)[number]) => restOf(kind, value),
            show: ({ value }: (typeof good)[number]) => {
              const text = textsOf(kind, value as never)[key];
              return key === "day" ? fullDay(text) : text || "None";
            },
          }))}
          first={5}
          id={({ line }) => String(line)}
          label="What will be added"
          rows={good}
        />
      ) : null}
      {before.length && good.length ? (
        <div>
          <SegmentedControl
            aria-label="What happens to those already here"
            data={[
              { value: "no", label: `Keep my ${counted(before.length, kind)}` },
              { value: "yes", label: "Replace them" },
            ]}
            onChange={setInstead}
            radius="xl"
            value={instead}
          />
          {again && instead === "no" && kind !== "simulations" ? (
            <Text c="var(--app-loss)" mt="xs" role="status" size="sm">
              You already have {again} of these. Keeping both counts them twice.
            </Text>
          ) : null}
        </div>
      ) : null}
      {failed ? (
        <Alert color="red" radius="lg" role="alert" variant="light">
          {NOT_SAVED}
        </Alert>
      ) : null}
      {good.length ? (
        <Button
          onClick={() => {
            const values = good.map(({ value }) => value);
            if (book.add(kind, values as never[], instead === "yes")) onDone();
            else setFailed(true);
          }}
          radius="xl"
          style={{ alignSelf: "flex-start" }}
        >
          {instead === "yes" && before.length
            ? `Replace ${before.length} with ${counted(good.length, kind)}`
            : `Add ${counted(good.length, kind)}`}
          {bad.length ? `, leave out ${bad.length}` : ""}
        </Button>
      ) : null}
    </Stack>
  );
}
