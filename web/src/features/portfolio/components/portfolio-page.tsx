"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { ShareList } from "@/components/charts/share-list";
import { type Column, DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import {
  amount,
  cents,
  dollars,
  fullDay,
  shortDay,
  signedDollars,
  signedPercent,
  toneOf,
  shortDollars,
} from "@/lib/format";
import { NothingYet } from "@/features/demo/components/nothing-yet";
import { ResetDemo } from "@/features/demo/components/reset-demo";
import { demoHoldings } from "@/features/demo/lib/demo-books";
import {
  AddButton,
  type Asked,
  useFiguresDialog,
} from "@/features/own-figures/components/add-figures";
import { Unreadable } from "@/features/own-figures/components/unreadable";
import { textsOf } from "@/features/own-figures/lib/fields";
import {
  BookProvider,
  type Figures as OwnFigures,
  useFigures,
} from "@/features/own-figures/lib/figures";
import { gainOn, historyOf, holdingsFrom } from "@/features/own-figures/lib/own-pages";
import { dayAndYear } from "@/features/prices/lib/chart-data";
import { sourceName } from "@/features/prices/lib/connection";
import { Alert, Button, Grid, SegmentedControl, Select, Stack, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import {
  dayChange,
  type Holding,
  type Holdings,
  type Place,
  PLACES,
  totalOf,
  worth,
} from "../lib/holdings";
import { atGenuine, type SharePrices } from "../lib/share-prices";

const RANGES = [
  { value: "31", label: "1M" },
  { value: "183", label: "6M" },
  { value: "366", label: "1Y" },
];

const ABOUT = "Everything you hold in one place, and how its value has changed.";

/** The owner's own holdings, or a word that there are none. Samples never show here. */
export function RealPortfolio() {
  const figures = useFigures();
  const { ask, dialog } = useFiguresDialog(["holdings"]);
  return (
    <Stack gap="xl">
      <PageHead
        source={figures?.holdings.length ? "what you’ve added" : undefined}
        title="Portfolio"
        tools={
          figures ? (
            <AddButton onClick={() => ask({ kind: "holdings" })}>
              {figures.holdings.length ? "Add holdings" : "Add your own"}
            </AddButton>
          ) : null
        }
      >
        {ABOUT}
      </PageHead>
      {!figures ? (
        <Unreadable />
      ) : figures.holdings.length ? (
        <OwnPortfolio figures={figures} onChange={(id) => ask(changing(figures, id))} />
      ) : (
        <NothingYet title="No holdings yet">
          Add what you hold by typing it in or uploading a file, and your total shows here.
        </NothingYet>
      )}
      {dialog}
    </Stack>
  );
}

const changing = ({ holdings }: OwnFigures, id: string): Asked => ({
  kind: "holdings",
  id,
  texts: textsOf("holdings", holdings.find((each) => each.id === id)!),
});

interface DemoPortfolioProps {
  start: OwnFigures;
  /** How far each holding it starts with moved in the last day, in percent. */
  moved: Record<string, number | null>;
  /** Genuine share prices, where they may show. */
  shares: SharePrices | null;
  /** True when there should have been genuine prices. */
  failed: boolean;
}

/** Made-up holdings to change freely. Nothing here reaches the owner's own. */
export function DemoPortfolio({ start, moved, shares, failed }: DemoPortfolioProps) {
  const book = useMemo(() => demoHoldings(start), [start]);
  return (
    <BookProvider value={book}>
      <DemoHoldings failed={failed} moved={moved} shares={shares} start={start} />
    </BookProvider>
  );
}

function DemoHoldings({ start, moved, shares, failed }: DemoPortfolioProps) {
  const figures = useFigures();
  const { ask, dialog } = useFiguresDialog(["holdings"]);
  const first = new Map(start.holdings.map((each) => [each.id, each.price]));
  const holdings = atGenuine(
    holdingsFrom(figures?.holdings ?? []).map((each) => ({
      ...each,
      // What's known about the last day only fits the price it came with
      change: first.get(each.id) === each.price ? (moved[each.id] ?? null) : null,
    })),
    shares,
  );

  return (
    <Stack gap="xl">
      <PageHead
        madeUp={
          shares
            ? `The holdings are made up. QQQ and SPY are at genuine prices from ${sourceName(shares.source)}, ${dayAndYear(shares.prices.QQQ.at)}. Every other price is made up.`
            : undefined
        }
        source={null}
        title="Portfolio"
        tools={
          figures ? (
            <AddButton onClick={() => ask({ kind: "holdings" })}>Add holdings</AddButton>
          ) : null
        }
      >
        {ABOUT}
      </PageHead>
      <ResetDemo />
      {failed ? (
        <Alert
          color="yellow"
          radius="lg"
          title="Genuine share prices can’t be read"
          variant="light"
        >
          QQQ and SPY are at made-up prices until they can.
        </Alert>
      ) : null}
      {figures ? (
        <DemoFigures
          history={historyOf(figures)}
          holdings={holdings}
          onChange={(id) => ask(changing(figures, id))}
        />
      ) : (
        <Unreadable />
      )}
      {dialog}
    </Stack>
  );
}

const unpricedNote = (holdings: Holding[], name: string) => {
  const unpriced = holdings.filter(({ price }) => price === null).length;
  return unpriced
    ? `Leaves out ${unpriced} ${unpriced === 1 ? name : `${name}s`} with no known price`
    : undefined;
};

function ValueChart({ days }: { days: Holdings["history"] }) {
  return (
    <LineChart
      at={(index) => fullDay(days[index].day)}
      axis={shortDollars}
      dates={spread(days.length, (index) => shortDay(days[index].day), Math.min(days.length, 5))}
      format={dollars}
      key={days.length}
      label="Total value over time"
      series={[{ name: "Total value", values: days.map((each) => each.total) }]}
    />
  );
}

const changeColumn = (onChange: (id: string) => void): Column<Holding> => ({
  name: "Change",
  show: ({ id, name }) => (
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
});

function OwnPortfolio({
  figures,
  onChange,
}: {
  figures: OwnFigures;
  onChange: (id: string) => void;
}) {
  const holdings = holdingsFrom(figures.holdings);
  const history = historyOf(figures);
  const gains = new Map(figures.holdings.map((each) => [each.id, gainOn(each)]));
  const known = [...gains.values()].filter((gain) => gain !== null);
  const gain = cents(known.reduce((sum, each) => sum + each, 0));

  return (
    <>
      <Panel
        note="Prices are the ones you entered, so change them when they move."
        title="Total value"
      >
        <Figures
          items={[
            {
              label: "Now",
              value: dollars(totalOf(holdings)),
              note: unpricedNote(holdings, "holding"),
            },
            {
              label: "Gain on what you paid",
              value: known.length ? signedDollars(gain) : "Unknown",
              tone: known.length ? toneOf(gain) : undefined,
              note: known.length
                ? `From ${known.length} of ${holdings.length} holdings`
                : "Add what you paid to see it",
            },
          ]}
        />
        {history.length > 1 ? (
          <>
            <ValueChart days={history} />
            <Text c="dimmed" size="sm">
              One point for each day you changed something. It also moves when you add or remove a
              holding.
            </Text>
          </>
        ) : (
          <Text c="dimmed" size="sm">
            A chart starts here once you’ve changed your holdings on two different days.
          </Text>
        )}
      </Panel>
      <Breakdown
        columns={[
          {
            name: "Gain",
            number: true,
            by: ({ id }) => gains.get(id) ?? -Infinity,
            show: ({ id }) => {
              const each = gains.get(id) ?? null;
              return each === null ? "Unknown" : signedDollars(each);
            },
            tone: ({ id }) => toneOf(gains.get(id) ?? 0),
          },
        ]}
        holdings={holdings}
        last={changeColumn(onChange)}
      />
    </>
  );
}

function DemoFigures({
  holdings,
  history,
  onChange,
}: Holdings & { onChange: (id: string) => void }) {
  const [range, setRange] = useState("183");

  const total = totalOf(holdings);
  const today = cents(holdings.reduce((sum, holding) => sum + (dayChange(holding) ?? 0), 0));
  // The last point is now, at the latest prices
  const days = history
    .slice(-Number(range))
    .map((each, index, all) => (index === all.length - 1 ? { ...each, total } : each));
  const from = days[0];
  const change = from ? cents(total - from.total) : 0;

  return (
    <>
      <Panel
        note="It also moves when you add, change or remove a holding."
        title="Total value"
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
        <Figures
          items={[
            {
              label: "Now",
              value: dollars(total),
              note: unpricedNote(holdings, "holding"),
            },
            {
              label: "Since yesterday",
              value: signedDollars(today),
              tone: toneOf(today),
              note: total === today ? undefined : signedPercent((today / (total - today)) * 100),
            },
            ...(from
              ? [
                  {
                    label: `Since ${fullDay(from.day)}`,
                    value: signedDollars(change),
                    tone: toneOf(change),
                    note: from.total ? signedPercent((change / from.total) * 100) : undefined,
                  },
                ]
              : []),
          ]}
        />
        {days.length > 1 ? <ValueChart days={days} /> : null}
      </Panel>

      <Breakdown
        columns={[
          {
            name: "Last day",
            number: true,
            by: (each) => dayChange(each) ?? 0,
            show: ({ change: moved }) => (moved === null ? "Unknown" : signedPercent(moved)),
            tone: ({ change: moved }) => (moved === null ? undefined : toneOf(moved)),
          },
        ]}
        holdings={holdings}
        last={changeColumn(onChange)}
      />
    </>
  );
}

/** Where it sits, and every holding. `columns` go before the value, and `last` after it. */
function Breakdown({
  holdings,
  columns,
  last,
}: {
  holdings: Holding[];
  columns: Column<Holding>[];
  last?: Column<Holding>;
}) {
  const [asked, setPlace] = useState<Place | "All">("All");
  const used = PLACES.filter((each) => holdings.some((holding) => holding.place === each));
  // The last holding of a kind can go while that kind is picked
  const place = asked !== "All" && used.includes(asked) ? asked : "All";
  const parts = used.map((name) => ({
    name,
    value: totalOf(holdings.filter((holding) => holding.place === name)),
  }));

  return (
    <Grid gap="lg">
      <Grid.Col span={{ base: 12, lg: 4 }}>
        <Panel order={2} title="Where it sits">
          <ShareList parts={parts} />
        </Panel>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 8 }}>
        <Panel
          order={2}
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
          <DataTable<Holding>
            across={3}
            columns={[
              { name: "Holding", show: (each) => each.name, sub: ({ detail }) => detail },
              {
                name: "Amount",
                number: true,
                show: (each) => (each.amount === 1 ? "1" : amount(each.amount, 8)),
              },
              {
                name: "Price",
                number: true,
                wide: true,
                show: ({ price }) => (price === null ? "No price" : dollars(price)),
              },
              ...columns,
              {
                name: "Value",
                number: true,
                by: (each) => worth(each) ?? -Infinity,
                show: (each) => {
                  const value = worth(each);
                  return value === null ? "No price" : dollars(value);
                },
              },
              ...(last ? [last] : []),
            ]}
            id={({ id }) => id}
            label="Holdings"
            rows={holdings.filter((each) => place === "All" || each.place === place)}
          />
        </Panel>
      </Grid.Col>
    </Grid>
  );
}
