"use client";

import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { amount, fullDay, shortDay } from "@/lib/format";
import { SegmentedControl, Stack } from "@mantine/core";
import { useState } from "react";
import type { Coverage, DayState, Gap, PriceDataReport } from "../lib/types";
import classes from "./price-data-page.module.css";

const STATES: Record<DayState, string> = {
  complete: "Nothing missing",
  explained: "Missing, with a reason",
  unexplained: "Missing, no reason found",
};

const Cell = ({ state, title }: { state: DayState; title?: string }) => (
  <span aria-hidden className={classes.cell} data-state={state} title={title}>
    {state === "unexplained" ? "!" : null}
  </span>
);

function Row({ name, kind, days }: Coverage) {
  const missing = days.filter(({ state }) => state !== "complete").length;
  return (
    <div className={classes.row}>
      <div>
        <b>{name}</b>
        <small>{kind}</small>
      </div>
      <div className={classes.days}>
        {days.map(({ day, state }) => (
          <Cell key={day} state={state} title={`${shortDay(day)}: ${STATES[state]}`} />
        ))}
      </div>
      <span className={classes.count}>{missing ? `${missing} with gaps` : "No gaps"}</span>
    </div>
  );
}

export function PriceDataPage({
  report: { coverage, gaps },
  source,
}: {
  report: PriceDataReport;
  source: string | null;
}) {
  const [which, setWhich] = useState("all");
  const unexplained = gaps.filter(({ reason }) => reason === null);
  const skipped = new Set(unexplained.map(({ name, day }) => `${name} ${day}`)).size;

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Price data">
        What has been downloaded, and every minute that’s missing from it.
      </PageHead>

      <Panel title="Last 30 days">
        <Figures
          items={[
            {
              label: "Prices stored",
              value: amount(coverage.reduce((sum, { prices }) => sum + prices, 0)),
            },
            { label: "Gaps with a reason", value: String(gaps.length - unexplained.length) },
            { label: "Gaps without one", value: String(unexplained.length) },
            { label: "Days tests skip", value: String(skipped), note: "Across every instrument" },
          ]}
        />
        <div className={classes.rows}>
          {coverage.map((each) => (
            <Row key={each.name} {...each} />
          ))}
        </div>
        <ul className={classes.key}>
          {(Object.keys(STATES) as DayState[]).map((state) => (
            <li key={state}>
              <Cell state={state} />
              {STATES[state]}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        note="A quiet option isn’t a fault. A gap with no reason is, so tests leave that day out."
        order={2}
        title="Every gap"
        tools={
          <SegmentedControl
            aria-label="Which gaps"
            data={[
              { value: "all", label: "All" },
              { value: "unexplained", label: "No reason found" },
            ]}
            onChange={setWhich}
            radius="xl"
            value={which}
          />
        }
      >
        <DataTable<Gap>
          columns={[
            { name: "Instrument", show: ({ name }) => name, sub: ({ day }) => fullDay(day) },
            { name: "Missing", show: ({ from, to }) => `${from} to ${to}` },
            {
              name: "Minutes",
              number: true,
              by: ({ minutes }) => minutes,
              show: ({ minutes }) => minutes,
            },
            { name: "Reason", show: ({ reason }) => reason ?? "None found" },
            { name: "Tests", show: ({ reason }) => (reason ? "Use this day" : "Skip this day") },
          ]}
          empty="No gaps found."
          id={({ id }) => id}
          label="Gaps"
          rows={which === "all" ? gaps : unexplained}
        />
      </Panel>

      <Panel order={3} title="What’s stored">
        <DataTable<Coverage>
          columns={[
            { name: "Instrument", show: ({ name }) => name, sub: ({ kind }) => kind },
            { name: "Since", show: ({ from }) => fullDay(from) },
            { name: "Trading hours", show: ({ hours }) => hours },
            {
              name: "Prices",
              number: true,
              by: ({ prices }) => prices,
              show: ({ prices }) => amount(prices),
            },
          ]}
          id={({ name }) => name}
          label="Stored prices"
          rows={coverage}
        />
      </Panel>
    </Stack>
  );
}
