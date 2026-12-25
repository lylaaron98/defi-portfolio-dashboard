"use client";

import { fullDay } from "@/lib/format";
import { Alert, Anchor, Text } from "@mantine/core";
import { type Currency, CURRENCIES, type RatesAnswer } from "../lib/currencies";

const SOURCE = "https://www.federalreserve.gov/releases/h10/current/";

interface RateNoteProps {
  answer: RatesAnswer;
  currency: Currency;
}

/** Says which exchange rate a total used and how old it is, or that there isn't one. */
export function RateNote({ answer: { rates, old, problem }, currency }: RateNoteProps) {
  if (!rates) {
    return (
      <Alert color="yellow" radius="lg" role="status" variant="light">
        {problem} Until then, only what’s already in {CURRENCIES[currency].name} is counted.
      </Alert>
    );
  }
  const other: Currency = currency === "USD" ? "SGD" : currency;
  return (
    <Text c={old ? "var(--app-loss)" : "dimmed"} size="sm">
      {old ? "This exchange rate is old. " : null}1 US dollar was{" "}
      {rates.perDollar[other].toFixed(4)} {CURRENCIES[other].name} on {fullDay(rates.day)}, from the{" "}
      <Anchor href={SOURCE} inherit rel="noreferrer" target="_blank">
        US Federal Reserve
      </Anchor>
      . It comes out once a week.
    </Text>
  );
}
