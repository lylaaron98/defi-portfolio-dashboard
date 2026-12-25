"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { money, signedMoney } from "@/features/money/lib/show";
import type { Line } from "@/features/money/lib/total";
import { amount, fullDay, signedPercent, toneOf } from "@/lib/format";
import { Button, Select } from "@mantine/core";
import { useState } from "react";
import { type Holding, type Place, PLACES } from "../lib/holdings";
import type { Shared } from "./portfolio-page";

type Row = Line<Holding>;

/** Every holding. A price keeps its own currency, and only the last figure is converted. */
export function HoldingsTable({ lines, currency, gains, onChange }: Shared) {
  const [asked, setPlace] = useState<Place | "All">("All");
  const used = PLACES.filter((each) => lines.some(({ holding }) => holding.place === each));
  // The last holding of a kind can go while that kind is picked
  const place = asked !== "All" && used.includes(asked) ? asked : "All";

  return (
    <Panel
      title="What you hold"
      tools={
        <Select
          allowDeselect={false}
          aria-label="Kind of holding"
          data={["All", ...used]}
          onChange={(next) => next && setPlace(next)}
          radius="xl"
          value={place}
          w={200}
        />
      }
    >
      <DataTable<Row>
        across={2}
        columns={[
          {
            name: "Holding",
            show: ({ holding }) => holding.name,
            sub: ({ holding }) => holding.detail,
          },
          {
            name: "Amount",
            number: true,
            // A tiny balance isn't nothing, so it never rounds down to a plain 0
            show: ({ holding }) =>
              holding.read && holding.amount > 0 && holding.amount < 1e-8
                ? "Under 0.00000001"
                : holding.amount === 1
                  ? "1"
                  : amount(holding.amount, 8),
          },
          {
            name: "Price",
            number: true,
            wide: true,
            show: ({ holding: { price, currency: own } }) =>
              price === null
                ? "No price"
                : // Rounding to the cent would show a coin worth less than one as free
                  money(price, own, price < 1 ? 8 : 2),
            sub: ({ holding: { asOf, price } }) =>
              price === null ? null : asOf ? fullDay(asOf) : "No date",
          },
          gains
            ? {
                name: "Gain",
                number: true,
                by: ({ holding }) => gains.get(holding.id) ?? -Infinity,
                show: ({ holding }) => {
                  const each = gains.get(holding.id) ?? null;
                  return each === null ? "Unknown" : signedMoney(each, currency);
                },
                tone: ({ holding }) => toneOf(gains.get(holding.id) ?? 0),
              }
            : {
                name: "Last day",
                number: true,
                by: ({ holding }) => holding.change ?? -Infinity,
                show: ({ holding: { change } }) =>
                  change === null ? "Unknown" : signedPercent(change),
                tone: ({ holding: { change } }) => (change === null ? undefined : toneOf(change)),
              },
          {
            name: `Value in ${currency}`,
            number: true,
            by: ({ value }) => value ?? -Infinity,
            show: ({ value, missing }) =>
              value === null
                ? missing === "rate"
                  ? "No exchange rate"
                  : "No price"
                : money(value, currency),
          },
          ...(onChange
            ? [
                {
                  name: "Change",
                  show: ({ holding: { id, name, read } }: Row) =>
                    read ? (
                      "Automatic"
                    ) : (
                      <Button
                        aria-label={`Change ${name}`}
                        onClick={() => onChange(id)}
                        radius="xl"
                        size="compact-sm"
                        variant="light"
                      >
                        Change
                      </Button>
                    ),
                },
              ]
            : []),
        ]}
        id={({ holding }) => holding.id}
        label="Holdings"
        rows={lines.filter(({ holding }) => place === "All" || holding.place === place)}
      />
    </Panel>
  );
}
