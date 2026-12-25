"use client";

import {
  Alert,
  Autocomplete,
  Button,
  Group,
  Select,
  SimpleGrid,
  Textarea,
  TextInput,
} from "@mantine/core";
import { type FormEvent, useState } from "react";
import { type Field, FIELDS, type Kind, readRow, type Texts } from "../lib/fields";
import { sameName, today, useBook } from "../lib/figures";
import type { Asked } from "./add-figures";

export const NOT_SAVED =
  "Your browser didn’t save this. It may be full, or set not to keep anything for this site.";

/** What a new one most often is. A saved one is never filled in for you. */
const startOf = (kind: Kind): Texts =>
  kind === "holdings" ? { currency: "USD", asOf: today() } : {};

export function EntryForm({
  asked: { kind, id, texts },
  onDone,
}: {
  asked: Asked;
  onDone: () => void;
}) {
  const book = useBook();
  const figures = book.use();
  const [filled, setFilled] = useState<Texts>(texts ?? startOf(kind));
  const [problems, setProblems] = useState<Texts>({});
  const [failed, setFailed] = useState("");
  const [sure, setSure] = useState(false);

  const names = [
    ...new Set([
      ...(figures?.simulations ?? []).map(({ name }) => name),
      ...(figures?.trades ?? []).map(({ simulation }) => simulation),
    ]),
  ];
  const own = figures?.simulations.find((each) => each.id === id);
  const itsTrades = own
    ? (figures?.trades ?? []).filter((each) => sameName(each.simulation, own.name)).length
    : 0;

  const save = (event: FormEvent) => {
    event.preventDefault();
    const answer = readRow(kind, filled);
    if (answer.problems) {
      setProblems(answer.problems);
      // Goes to the first box that needs changing
      const first = FIELDS[kind].find(({ key }) => answer.problems[key])!;
      (event.currentTarget as HTMLFormElement)
        .querySelector<HTMLElement>(`[name="${first.key}"]`)
        ?.focus();
      return;
    }
    if (kind === "simulations") {
      const { name } = answer.value as { name: string };
      const taken = (figures?.simulations ?? []).some(
        (each) => each.id !== id && sameName(each.name, name),
      );
      if (taken) return setProblems({ name: "is already used by another simulation" });
    }
    if (id ? book.update(kind, id, answer.value) : book.add(kind, [answer.value])) onDone();
    else setFailed(NOT_SAVED);
  };

  const box = (field: Field) => {
    const { key, label, hint, input, required, choices } = field;
    const set = (text: string) => {
      setFilled({ ...filled, [key]: text });
      if (problems[key]) setProblems({ ...problems, [key]: "" });
    };
    const shared = {
      description: hint,
      error: problems[key] ? `This ${problems[key]}` : undefined,
      label,
      name: key,
      radius: "md" as const,
      value: filled[key] ?? "",
      withAsterisk: required,
    };
    if (input === "choice") {
      return (
        <Select
          {...shared}
          allowDeselect={false}
          data={choices}
          key={key}
          onChange={(next) => set(next ?? "")}
          value={filled[key] || null}
        />
      );
    }
    if (key === "simulation") {
      return <Autocomplete {...shared} autoComplete="off" data={names} key={key} onChange={set} />;
    }
    if (input === "long") {
      return (
        <Textarea
          {...shared}
          autosize
          key={key}
          minRows={3}
          onChange={(event) => set(event.currentTarget.value)}
        />
      );
    }
    return (
      <TextInput
        {...shared}
        autoComplete="off"
        inputMode={input === "number" ? "decimal" : undefined}
        key={key}
        onChange={(event) => set(event.currentTarget.value)}
        type={input === "date" || input === "time" ? input : "text"}
      />
    );
  };

  return (
    <form noValidate onSubmit={save}>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md" style={{ alignItems: "end" }}>
        {FIELDS[kind].map(box)}
      </SimpleGrid>
      {failed ? (
        <Alert color="red" mt="md" radius="lg" role="alert" variant="light">
          {failed}
        </Alert>
      ) : null}
      <Group justify="space-between" mt="lg">
        <Button radius="xl" type="submit">
          Save
        </Button>
        {id ? (
          <Button
            color="red"
            onClick={() => {
              if (!sure) setSure(true);
              else if (book.remove(kind, id)) onDone();
              else setFailed(NOT_SAVED);
            }}
            radius="xl"
            variant="light"
          >
            {!sure
              ? "Remove"
              : itsTrades
                ? `Remove it and its ${itsTrades === 1 ? "trade" : `${itsTrades} trades`}`
                : "Yes, remove it"}
          </Button>
        ) : null}
      </Group>
    </form>
  );
}
