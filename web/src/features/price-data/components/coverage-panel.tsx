"use client";

import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { amount, shortDay } from "@/lib/format";
import { Button } from "@mantine/core";
import type { Coverage, DayState, PriceDataReport, StoredDay } from "../lib/stored";
import classes from "./price-data-page.module.css";

const STATES: Record<DayState, string> = {
  complete: "Nothing missing",
  quiet: "Quiet, nobody traded",
  skipped: "Something’s wrong, so tests skip it",
};

const Cell = ({ state, title }: { state: DayState; title?: string }) => (
  <span aria-hidden className={classes.cell} data-state={state} title={title}>
    {state === "skipped" ? "!" : null}
  </span>
);

const about = ({ day, state, stored, notes }: StoredDay) =>
  [`${shortDay(day)}: ${STATES[state]}. ${amount(stored)} minutes stored.`, ...notes].join(" ");

const inWords = (days: StoredDay[]) => {
  const skipped = days.filter(({ state }) => state === "skipped").length;
  const quiet = days.filter(({ state }) => state === "quiet").length;
  if (skipped) return `${skipped} to skip`;
  return quiet ? `${quiet} quiet` : "All complete";
};

interface CoveragePanelProps {
  report: PriceDataReport;
  /** Opens the gaps of one instrument. */
  onGaps: (id: string) => void;
}

export function CoveragePanel({ report: { coverage, gaps, odd }, onGaps }: CoveragePanelProps) {
  const checked = coverage.filter(({ days }) => days.length);
  const counted = coverage.filter(({ days }) => !days.length);
  const skipped = checked.flatMap(({ days }) => days).filter(({ state }) => state === "skipped");

  const row = ({ id, name, kind, days }: Coverage) => (
    <div className={classes.row} key={id}>
      <div>
        <b>{name}</b>
        <small>{kind}</small>
      </div>
      <div className={classes.days}>
        {days.map((each) => (
          <Cell key={each.day} state={each.state} title={about(each)} />
        ))}
      </div>
      {gaps.some(({ instrument }) => instrument === id) ? (
        <Button
          aria-label={`${name}: ${inWords(days)}. Show its gaps`}
          classNames={{ root: classes.count, inner: classes.end }}
          onClick={() => onGaps(id)}
          px={0}
          size="compact-sm"
          variant="transparent"
        >
          {inWords(days)}
        </Button>
      ) : (
        <span className={classes.count}>{inWords(days)}</span>
      )}
    </div>
  );

  return (
    <Panel
      note="The latest 30 days that were downloaded for each, oldest on the left. Shares have trading days only."
      title="Day by day"
    >
      <Figures
        items={[
          {
            label: "Prices stored",
            value: amount(coverage.reduce((sum, { prices }) => sum + prices, 0)),
            note: "Since the first download",
          },
          {
            label: "Days tests skip",
            value: String(skipped.length),
            note: "Across every instrument",
          },
          { label: "Gaps", value: String(gaps.length) },
          { label: "Odd prices", value: String(odd.length) },
        ]}
      />
      <div className={classes.rows}>{checked.map(row)}</div>
      <ul className={classes.key}>
        {(Object.keys(STATES) as DayState[]).map((state) => (
          <li key={state}>
            <Cell state={state} />
            {STATES[state]}
          </li>
        ))}
      </ul>
      {counted.length ? (
        <p className={classes.aside}>
          {counted.map(({ name }) => name).join(" and ")} aren’t checked here, because there are
          thousands of contracts. Run <code>make check-options</code> for those.
        </p>
      ) : null}
    </Panel>
  );
}
