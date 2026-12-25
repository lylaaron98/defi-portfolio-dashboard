"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { money, shortMoney, signedMoney } from "@/features/money/lib/show";
import { cents, fullDay, shortDay, signedPercent, toneOf } from "@/lib/format";
import { SegmentedControl, Text } from "@mantine/core";
import { useState } from "react";
import { totalIn } from "../lib/holdings";
import type { Shared } from "./portfolio-page";

const RANGES = [
  { value: "31", label: "1M" },
  { value: "183", label: "6M" },
  { value: "366", label: "1Y" },
  { value: "all", label: "All" },
];

export function History({ history, currency, answer, holdings }: Shared) {
  const [range, setRange] = useState("183");
  // Back from the last point, which can be a while ago
  const end = history[history.length - 1]?.day ?? "";
  const from =
    range === "all" || !end
      ? ""
      : new Date(Date.parse(end) - (Number(range) - 1) * 86_400_000).toISOString().slice(0, 10);
  const days = history
    .filter(({ day }) => day >= from)
    .flatMap(({ day, amounts }) => {
      const total = totalIn(amounts, currency, answer.rates);
      return total === null ? [] : [{ day, total }];
    });
  const [first] = days;
  const last = days[days.length - 1];
  const change = days.length > 1 ? cents(last.total - first.total) : 0;

  return (
    <Panel
      note={`Every day uses the latest exchange rate, so rate changes don’t move the line. Adding, changing or removing a holding does.${
        holdings.some(({ read }) => read)
          ? " Exchange balances aren’t kept, so they aren’t in this line."
          : ""
      }`}
      title="Total over time"
      tools={
        <SegmentedControl
          aria-label="Time range"
          data={RANGES}
          onChange={setRange}
          radius="xl"
          value={range}
        />
      }
    >
      {days.length > 1 ? (
        <>
          <Figures
            items={[
              { label: `On ${fullDay(last.day)}`, value: money(last.total, currency) },
              {
                label: `Since ${fullDay(first.day)}`,
                value: signedMoney(change, currency),
                tone: toneOf(change),
                note: first.total > 0 ? signedPercent((change / first.total) * 100) : undefined,
              },
            ]}
          />
          <LineChart
            at={(index) => fullDay(days[index].day)}
            axis={(value) => shortMoney(value, currency)}
            dates={spread(
              days.length,
              (index) => shortDay(days[index].day),
              Math.min(days.length, 5),
            )}
            format={(value) => money(value, currency)}
            key={`${days.length} ${currency}`}
            label="Total value over time"
            series={[{ name: "Total value", values: days.map(({ total }) => total) }]}
          />
        </>
      ) : (
        <Text c="dimmed" size="sm">
          {history.length > 1 && !answer.rates
            ? "This needs an exchange rate, and there isn’t one right now."
            : history.length > 1
              ? "Nothing changed on two different days in this time. Pick a longer one."
              : "A chart starts here once you’ve changed your holdings on two different days."}
        </Text>
      )}
    </Panel>
  );
}
