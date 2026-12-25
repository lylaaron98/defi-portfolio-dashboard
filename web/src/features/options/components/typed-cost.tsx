"use client";

import { Panel } from "@/components/page/panel";
import { NumberInput, SegmentedControl, SimpleGrid, Text } from "@mantine/core";
import { useState } from "react";
import { type OptionKind, RATE } from "../lib/pricing";
import { ContractCount, CostAnswer } from "./cost-panel";

const BOXES = [
  { name: "share", label: "Share price" },
  { name: "strike", label: "Strike" },
  { name: "bid", label: "Bid" },
  { name: "ask", label: "Ask" },
  { name: "days", label: "Days until it expires" },
] as const;
type Name = (typeof BOXES)[number]["name"];

/** The same cost check for prices typed in from anywhere, such as a broker's app. */
export function TypedCost() {
  const [kind, setKind] = useState<OptionKind>("call");
  const [count, setCount] = useState(1);
  const [typed, setTyped] = useState<Partial<Record<Name, number | string>>>({});

  // A box gives text while it ends in a point or a zero, such as 2.40
  const [share, strike, bid, ask, days] = BOXES.map(({ name }) => Number(typed[name] || 0));
  const filled = BOXES.every(({ name }) => (typed[name] ?? "") !== "");
  const usable = filled && share > 0 && strike > 0 && ask > 0;

  return (
    <Panel
      note="Copy the prices from your broker’s app. They stay on this page."
      order={5}
      title="Check any option"
      tools={
        <SegmentedControl
          aria-label="Call or put"
          data={[
            { value: "call", label: "Call" },
            { value: "put", label: "Put" },
          ]}
          onChange={setKind}
          radius="xl"
          value={kind}
        />
      }
    >
      <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} spacing="md">
        {BOXES.map(({ name, label }) => (
          <NumberInput
            allowDecimal={name !== "days"}
            allowNegative={false}
            clampBehavior="strict"
            decimalScale={name === "days" ? 0 : 4}
            hideControls
            key={name}
            label={label}
            max={name === "days" ? 1500 : 1_000_000}
            min={0}
            onChange={(next) => setTyped((before) => ({ ...before, [name]: next }))}
            prefix={name === "days" ? undefined : "$"}
            radius="xl"
            value={typed[name] ?? ""}
          />
        ))}
        <ContractCount onChange={setCount} value={count} />
      </SimpleGrid>
      {usable ? (
        <CostAnswer
          contracts={count}
          quote={{
            kind,
            share,
            strike,
            days,
            rate: RATE,
            // A bid of nothing means nobody would buy it
            bid: bid || null,
            ask,
          }}
          symbol="Share"
        />
      ) : (
        <Text c="dimmed" size="sm">
          {filled
            ? "The share price, strike and ask have to be more than zero."
            : "Fill in every box to see what it costs."}
        </Text>
      )}
    </Panel>
  );
}
