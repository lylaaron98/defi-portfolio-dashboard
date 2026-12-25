"use client";

import { Button, Collapse, Group, NumberInput, SimpleGrid, Stack, Text } from "@mantine/core";
import { useId, useState } from "react";
import { type Fees, NO_FEES, saveFees } from "../lib/fees";

const BOXES: { name: keyof Fees; label: string; hint: string; max?: number }[] = [
  { name: "commission", label: "Commission", hint: "Each contract" },
  { name: "commissionLeast", label: "Least commission", hint: "Each order" },
  { name: "platform", label: "Platform fee", hint: "Each contract" },
  { name: "platformLeast", label: "Least platform fee", hint: "Each order" },
  { name: "other", label: "Exchange and clearing", hint: "Each contract, all added up" },
  { name: "tax", label: "Tax on fees", hint: "On commission and platform fee", max: 100 },
];

/** Where the broker's fees are typed in. They're saved as they're typed. */
export function FeesForm({ fees }: { fees: Fees | null }) {
  const [open, setOpen] = useState(false);
  // What's in each box as typed, because "0." isn't yet a number
  const [typed, setTyped] = useState<Partial<Record<keyof Fees, number | string>>>({});
  const id = useId();
  return (
    <div>
      <Group gap="sm">
        <Button
          aria-controls={id}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setTyped({});
          }}
          radius="xl"
          size="xs"
          variant="light"
        >
          {open ? "Done" : fees ? "Change your fees" : "Add your broker’s fees"}
        </Button>
        {open && fees ? (
          <Button
            color="gray"
            onClick={() => {
              saveFees(null);
              setTyped({});
            }}
            radius="xl"
            size="xs"
            variant="subtle"
          >
            Remove fees
          </Button>
        ) : null}
      </Group>
      <Collapse expanded={open} id={id}>
        <Stack gap="sm" pt="md">
          <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="md">
            {BOXES.map(({ name, label, hint, max = 1000 }) => (
              <NumberInput
                allowNegative={false}
                clampBehavior="strict"
                decimalScale={4}
                description={hint}
                hideControls
                key={name}
                label={label}
                max={max}
                min={0}
                onChange={(next) => {
                  setTyped((before) => ({ ...before, [name]: next }));
                  saveFees({ ...(fees ?? NO_FEES), [name]: Number(next) || 0 });
                }}
                placeholder="0"
                radius="xl"
                value={typed[name] ?? fees?.[name] ?? ""}
                {...(name === "tax" ? { suffix: "%" } : { prefix: "$" })}
              />
            ))}
          </SimpleGrid>
          <Text c="dimmed" size="xs">
            Saved in this browser as you type, and never sent to the site. Selling can also have
            small charges of a cent or two that aren’t counted here.
          </Text>
        </Stack>
      </Collapse>
    </div>
  );
}
