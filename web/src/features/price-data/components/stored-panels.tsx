"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { amount, fullDay, monthYear } from "@/lib/format";
import { Select } from "@mantine/core";
import { useState } from "react";
import { type Coverage, everyMonth } from "../lib/stored";
import classes from "./price-data-page.module.css";

export function StoredPanels({ coverage }: { coverage: Coverage[] }) {
  const held = coverage.filter(({ months }) => months.length);
  const [id, setId] = useState(held[0]?.id);
  const months = everyMonth(held.find((each) => each.id === id)?.months ?? []);
  const most = Math.max(...months.map(({ prices }) => prices));

  return (
    <>
      <Panel note="One price for each minute that had a trade." title="What’s stored">
        <DataTable<Coverage>
          columns={[
            {
              name: "Instrument",
              show: ({ name }) => name,
              sub: ({ kind, contracts }) =>
                contracts ? `${kind}, ${amount(contracts)} contracts` : kind,
            },
            { name: "From", show: ({ first }) => (first ? fullDay(first) : "Nothing yet") },
            { name: "To", show: ({ last }) => (last ? fullDay(last) : "Nothing yet") },
            { name: "Source", show: ({ source }) => source },
            {
              name: "Prices",
              number: true,
              by: ({ prices }) => prices,
              show: ({ prices }) => amount(prices),
            },
          ]}
          id={(each) => each.id}
          label="Stored prices"
          rows={coverage}
        />
      </Panel>
      {months.length ? (
        <Panel
          note="A month that’s much shorter than its neighbours may be missing days. The first and last are often part months."
          order={2}
          title="Month by month"
          tools={
            <Select
              allowDeselect={false}
              aria-label="Months of"
              data={held.map((each) => ({ value: each.id, label: each.name }))}
              onChange={(next) => next && setId(next)}
              radius="xl"
              value={id}
              w={180}
            />
          }
        >
          <ol className={classes.months}>
            {months.map(({ month, prices }) => (
              <li key={month}>
                <span>{monthYear(`${month}-01`)}</span>
                <span aria-hidden className={classes.track}>
                  <span style={{ width: `${(prices / most) * 100}%` }} />
                </span>
                <b>{prices ? amount(prices) : "None"}</b>
              </li>
            ))}
          </ol>
        </Panel>
      ) : null}
    </>
  );
}
