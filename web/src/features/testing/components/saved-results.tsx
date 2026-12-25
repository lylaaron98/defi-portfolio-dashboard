"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { type Column, DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { ROUTES } from "@/lib/constants/routes";
import {
  amount,
  dollars,
  fullDay,
  percent,
  shortDay,
  signedDollars,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { Alert, Button, SegmentedControl, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ENOUGH_TRADES } from "../lib/results";
import {
  GAP_NAMES,
  grouped,
  type SavedGap,
  type SavedResult,
  type SavedResults as Results,
  type SavedRun,
  type SavedTest,
  type SavedTrade,
} from "../lib/saved-results";
import { VERDICTS } from "../lib/trust";
import { TrustPanel } from "./trust-panel";

const GROUPS_SHOWN = 4;
const ESTIMATES = "Both are estimates, because the real gap isn’t known.";

const timeInNewYork = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const signed = (value: number | null, missing = "None") =>
  value === null ? missing : signedDollars(value);
const profit = ({ profit: made }: SavedRun) => signed(made, "Not known");
const winRate = (run: SavedRun) => (run.winRate === null ? "None" : percent(run.winRate, 0));
const loss = (value: number | null) => (value === null ? null : -value);
const times = (count: number) =>
  count === 0 ? "never" : count === 1 ? "once" : `${amount(count)} times`;
const what = ({ name, options }: Pick<SavedTest, "name" | "options">) =>
  options ? `${name} options` : name;
const dates = ({ from, to }: { from: string; to: string }) =>
  from === to ? fullDay(from) : `${fullDay(from)} to ${fullDay(to)}`;
const part = (test: Pick<SavedTest, "part">) =>
  test.part === "final" ? "final check" : "practice";

const profitColumn = (index: number, name: string): Column<SavedTest> => ({
  name,
  number: true,
  by: ({ runs }) => runs[index]?.profit ?? -Infinity,
  show: ({ runs }) => (runs[index] ? profit(runs[index]) : "None"),
  tone: ({ runs }) => toneOf(runs[index]?.profit ?? 0),
});

/** Where a test has two gaps, the profit shows both and the rest are from the narrow one. */
const listColumns = (options: boolean): Column<SavedTest>[] => [
  {
    name: "Rule",
    show: ({ rule }) => rule,
    sub: ({ number, version }) => `Result ${number}, version ${version}`,
  },
  {
    name: "Trades",
    number: true,
    by: ({ runs }) => runs[0].trades,
    show: ({ runs: [run] }) => (
      <>
        {amount(run.trades)}
        {run.tooFew ? <span style={{ color: "var(--app-muted)" }}> (too few)</span> : null}
      </>
    ),
  },
  {
    name: "Won",
    number: true,
    by: ({ runs }) => runs[0].winRate ?? -1,
    show: ({ runs }) => winRate(runs[0]),
  },
  {
    name: "Largest fall",
    number: true,
    wide: true,
    by: ({ runs }) => -runs[0].largestFall,
    show: ({ runs }) => signedDollars(-runs[0].largestFall),
  },
  {
    name: "Worst day",
    number: true,
    wide: true,
    by: ({ runs }) => runs[0].worstDayChange,
    show: ({ runs }) => signedDollars(runs[0].worstDayChange),
  },
  ...(options
    ? [profitColumn(0, "After costs, narrow gap"), profitColumn(1, "After costs, wide gap")]
    : [profitColumn(0, "After costs")]),
  { name: "Trust", show: ({ trust }) => VERDICTS[trust.verdict].name },
];

interface Measure {
  name: string;
  show: (run: SavedRun) => string;
  note?: (run: SavedRun) => string;
  tone?: (run: SavedRun) => ReturnType<typeof toneOf>;
}

const MEASURES: Measure[] = [
  {
    name: "Profit after costs",
    show: profit,
    tone: ({ profit: made }) => toneOf(made ?? 0),
  },
  { name: "Trades won", show: winRate, note: ({ trades }) => `of ${amount(trades)}` },
  { name: "Average gain", show: ({ averageGain }) => signed(averageGain) },
  { name: "Average loss", show: ({ averageLoss }) => signed(loss(averageLoss)) },
  {
    name: "Largest fall",
    show: ({ largestFall }) => signedDollars(-largestFall),
    note: () => "from its highest point",
  },
  {
    name: "Worst day",
    show: ({ worstDayChange }) => signedDollars(worstDayChange),
    note: ({ worstDay }) => fullDay(worstDay),
  },
  { name: "Fees", show: ({ fees }) => signedDollars(-fees) },
  { name: "Cost of the gap", show: ({ gapCost }) => signedDollars(-gapCost) },
];

const leg = (price: number, lastTrade: number, word: string) => (
  <>
    {dollars(price)}
    <span style={{ color: "var(--app-muted)", display: "block", fontSize: "0.85em" }}>
      {word} {dollars(lastTrade)}
    </span>
  </>
);

const TRADE_COLUMNS: Column<SavedTrade>[] = [
  {
    name: "Trade",
    show: ({ name }) => name,
    sub: ({ bought, end }) => {
      const from = timeInNewYork.format(new Date(bought.at));
      if (!end) return `${from}, still held`;
      return `${from} to ${timeInNewYork.format(new Date(end.at))}${end.how === "expired" ? ", expired" : ""}`;
    },
  },
  {
    name: "Bought at",
    number: true,
    show: ({ bought }) => leg(bought.price, bought.lastTrade, "last trade"),
  },
  {
    name: "Ended at",
    number: true,
    show: ({ end }) =>
      end
        ? leg(end.price, end.lastTrade, end.how === "sold" ? "last trade" : "share at")
        : "Still held",
  },
  { name: "Quantity", number: true, wide: true, show: ({ quantity }) => amount(quantity) },
  {
    name: "Gap",
    number: true,
    wide: true,
    show: ({ gapCost }) => signedDollars(-gapCost),
  },
  { name: "Fees", number: true, wide: true, show: ({ fees }) => signedDollars(-fees) },
  {
    name: "Result",
    number: true,
    by: ({ gain }) => gain ?? 0,
    show: ({ gain }) => signed(gain, "Not finished"),
    tone: ({ gain }) => toneOf(gain ?? 0),
  },
];

function Warning({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Alert
      color="yellow"
      icon={<IconAlertTriangle aria-hidden />}
      radius="lg"
      title={title}
      variant="light"
    >
      {children}
    </Alert>
  );
}

function Detail({ result }: { result: SavedResult }) {
  const [asked, setGap] = useState<SavedGap>();
  const { details, runs, uses, final } = result;
  const detail = details.find(({ gap }) => gap === asked) ?? details[0];
  const tooFew = runs.filter((run) => run.tooFew);
  const [{ days }] = details;
  const uncertain = details.flatMap(({ gap, uncertain: lines }) =>
    lines.map((line) => (runs.length > 1 ? `${GAP_NAMES[gap]}: ${line}` : line)),
  );

  return (
    <>
      <Panel
        note={`Result ${result.number}, version ${result.version}. A ${part(result)} test on ${what(result)}, ${dates(result)}.${result.options ? ` ${ESTIMATES}` : ""}`}
        order={2}
        title={result.rule}
      >
        {result.problems.length ? (
          <Warning title="This result no longer adds up">
            {result.problems.map((problem) => (
              <Text key={problem} size="sm">
                {problem}
              </Text>
            ))}
          </Warning>
        ) : null}
        {tooFew.length ? (
          <Warning title="Too few trades to judge">
            It finished {tooFew.map(({ trades }) => amount(trades)).join(" and ")}. With fewer than{" "}
            {ENOUGH_TRADES}, luck explains the result as well as the rule does.
          </Warning>
        ) : null}
        {runs.length === 1 ? (
          <Figures
            items={MEASURES.map(({ name, show, note, tone }) => ({
              label: name,
              value: show(runs[0]),
              note: note?.(runs[0]),
              tone: tone?.(runs[0]),
            }))}
          />
        ) : (
          <DataTable<Measure>
            columns={[
              { name: "Estimate", show: ({ name }) => name },
              ...runs.map(
                (run): Column<Measure> => ({
                  name: GAP_NAMES[run.gap],
                  number: true,
                  show: ({ show, note }) => (note ? `${show(run)}, ${note(run)}` : show(run)),
                  tone: ({ tone }) => tone?.(run),
                }),
              ),
            ]}
            id={({ name }) => name}
            label="Both gaps side by side"
            rows={MEASURES}
          />
        )}
        <LineChart
          at={(index) => (index ? fullDay(days[index - 1].day) : "Before the first day")}
          axis={wholeDollars}
          dates={spread(days.length + 1, (index) => shortDay(days[Math.max(index - 1, 0)].day))}
          format={signedDollars}
          key={result.number}
          label={`${result.rule} total at the end of each day`}
          levels={[{ name: "Break even", value: 0 }]}
          series={details.map(({ gap, days: each }, index) => ({
            name: GAP_NAMES[gap],
            values: [0, ...each.map(({ total }) => total)],
            plain: index > 0,
          }))}
        />
      </Panel>

      <TrustPanel
        runs={runs.map((run) => ({ name: GAP_NAMES[run.gap], profit: run.profit }))}
        trust={result.trust}
      />

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Panel order={3} title="How it was tested">
          <Lines
            items={[
              { label: "Prices", value: `${result.source}, last trade of each minute` },
              { label: "Simulator", value: result.simulator },
              { label: "Days used", value: amount(days.length) },
              { label: "Days left out", value: amount(result.leftOut.length) },
              {
                label: "Days stopped by the loss limit",
                value: details.map(({ stopped }) => amount(stopped)).join(" and "),
              },
              { label: "Kept for a final check", value: dates(final) },
              { label: "Those dates were used", value: times(uses.final) },
              { label: "By this rule", value: times(uses.byRule) },
            ]}
          />
          <Text c="dimmed" size="sm">
            Each final check makes those dates say less.
            {uses.practice
              ? ` Practice tests also covered some of them ${times(uses.practice)}.`
              : ""}
          </Text>
        </Panel>
        <Panel order={3} title="What makes it less certain">
          {uncertain.length || result.leftOut.length ? (
            <Stack component="ul" gap={6} m={0} pl="md">
              {uncertain.map((line, index) => (
                <Text component="li" key={index} size="sm">
                  {line}
                </Text>
              ))}
              {result.leftOut.map(({ day, reason }) => (
                <Text component="li" key={day} size="sm">
                  Left out {fullDay(day)}: {reason}
                </Text>
              ))}
            </Stack>
          ) : (
            <Text size="sm">Every order was filled, and no day was left out.</Text>
          )}
        </Panel>
      </SimpleGrid>

      <Panel
        note={`Newest first, in New York time. Each price has the gap in it, with the stored trade it came from below.${
          detail.allTrades > detail.trades.length
            ? ` These are the latest ${amount(detail.trades.length)} of ${amount(detail.allTrades)}. To see them all, run make result NUMBER=${result.number} TRADES=yes.`
            : ""
        }`}
        order={4}
        title="Every trade"
        tools={
          details.length > 1 ? (
            <SegmentedControl
              aria-label="Trades with this gap"
              data={details.map(({ gap }) => ({ value: gap, label: GAP_NAMES[gap] }))}
              onChange={setGap}
              radius="xl"
              value={detail.gap}
            />
          ) : null
        }
      >
        <DataTable<SavedTrade>
          columns={TRADE_COLUMNS}
          empty="It never bought anything."
          first={8}
          id={({ name, bought }) => `${name} ${bought.at}`}
          key={`${result.number} ${detail.gap}`}
          label={`Trades by ${result.rule}`}
          rows={detail.trades}
        />
      </Panel>
    </>
  );
}

/** What the simulator saved on this computer. Tests are only listed together if they compare. */
export function SavedResults({ results }: { results: Results }) {
  const router = useRouter();
  const [loading, load] = useTransition();
  const [all, setAll] = useState(false);
  const { tests, open, problem } = results;
  const groups = grouped(tests);

  return (
    <>
      <Panel
        note="Results in the same table were tested in the same way: the same dates, prices, account and costs. Pick one to see how it got there."
        title="Test results"
      >
        {problem ? (
          <Alert color="red" radius="lg" title="Can’t show every result" variant="light">
            {problem}
          </Alert>
        ) : null}
        {!tests.length && !problem ? (
          <Text>No results yet. Run make simulate RULE=example, then reload this page.</Text>
        ) : null}
        <Stack aria-busy={loading} gap="xl">
          {(all ? groups : groups.slice(0, GROUPS_SHOWN)).map((group) => {
            const [first] = group;
            const title = `${what(first)}, ${part(first)}, ${dates(first)}`;
            return (
              <Stack gap="xs" key={first.group}>
                <Title order={3} size="h5">
                  {title}
                </Title>
                {first.options ? (
                  <Text c="dimmed" size="sm">
                    {ESTIMATES} Trades, wins and falls here are with the narrow one.
                  </Text>
                ) : null}
                <DataTable<SavedTest>
                  columns={listColumns(first.options)}
                  id={({ number }) => String(number)}
                  label={title}
                  onPick={({ number }) =>
                    load(() => router.push(`${ROUTES.TRADING}?result=${number}`, { scroll: false }))
                  }
                  picked={open ? String(open.number) : undefined}
                  rows={group}
                />
              </Stack>
            );
          })}
        </Stack>
        {groups.length > GROUPS_SHOWN ? (
          <Button
            onClick={() => setAll(!all)}
            radius="xl"
            size="xs"
            style={{ alignSelf: "start" }}
            variant="light"
          >
            {all ? "Show fewer" : `Show all ${groups.length} tables`}
          </Button>
        ) : null}
      </Panel>
      {open ? <Detail key={open.number} result={open} /> : null}
    </>
  );
}
