"use client";

import type { Figure } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { SubPages } from "@/components/page/sub-pages";
import { convert, type Currency, type RatesAnswer } from "@/features/money/lib/currencies";
import { signedMoney } from "@/features/money/lib/show";
import { SHOWN, shownIn } from "@/features/money/lib/shown-in";
import { type Line, linesOf } from "@/features/money/lib/total";
import { holdingsAt } from "@/features/exchanges/lib/counted";
import { useExchanges } from "@/features/exchanges/lib/use-exchanges";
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
  NONE,
  today,
  useFigures,
} from "@/features/own-figures/lib/figures";
import { gainOn, historyOf, holdingsFrom } from "@/features/own-figures/lib/own-pages";
import { useAskedPrices } from "@/features/prices/hooks/use-asked-prices";
import { dayAndYear, SYMBOLS } from "@/features/prices/lib/chart-data";
import { sourceName } from "@/features/prices/lib/connection";
import { QueryProvider } from "@/lib/query/QueryProvider";
import { ROUTES } from "@/lib/constants/routes";
import { cents, toneOf } from "@/lib/format";
import { Alert, Group, SegmentedControl, Stack } from "@mantine/core";
import { type ReactNode, useMemo } from "react";
import { amountsOf, type Holding, type Holdings } from "../lib/holdings";
import { atGenuine, type SharePrices, withLive } from "../lib/share-prices";
import { FromExchanges } from "./from-exchanges";
import { History } from "./history";
import { HoldingsTable } from "./holdings-table";
import { Overview } from "./overview";
import { Risk } from "./risk";

/** What every part of the page is given. */
export interface Shared extends Holdings {
  lines: Line<Holding>[];
  currency: Currency;
  answer: RatesAnswer;
  today: string;
  /** What each has made, in the currency shown. Samples don't have it. */
  gains?: Map<string, number | null>;
  gain?: Figure;
  onChange: (id: string) => void;
}

const ABOUT = "Everything you hold in one total, whichever account or currency it’s in.";

interface RealPortfolioProps {
  rates: RatesAnswer;
  /** True only on the owner's own computer, where their exchanges can be asked. */
  exchanges?: boolean;
}

/** The owner's own holdings, or a word that there are none. Samples never show here. */
export function RealPortfolio({ rates, exchanges = false }: RealPortfolioProps) {
  if (!exchanges) return <OwnHoldings rates={rates} />;
  return (
    <QueryProvider>
      <WithExchanges rates={rates} />
    </QueryProvider>
  );
}

function WithExchanges({ rates }: { rates: RatesAnswer }) {
  const asked = useExchanges();
  // An older answer isn't counted after a failure, because it would look like today's
  const read = asked.data && !asked.error ? holdingsAt(asked.data) : NOTHING_READ;
  return (
    <OwnHoldings
      rates={rates}
      read={read}
      reading={asked.isPending}
      word={<FromExchanges {...asked} />}
    />
  );
}

const NOTHING_READ: Holding[] = [];

interface OwnHoldingsProps {
  rates: RatesAnswer;
  /** What the owner's accounts say they hold, on top of what's typed in. */
  read?: Holding[];
  /** True until they first answer. */
  reading?: boolean;
  /** Says which accounts are in the total. */
  word?: ReactNode;
}

function OwnHoldings({ rates, read = NOTHING_READ, reading, word }: OwnHoldingsProps) {
  const figures = useFigures();
  const currency = shownIn.use();
  const { ask, dialog } = useFiguresDialog(["holdings"]);
  return (
    <Stack gap="xl">
      <PageHead
        source={
          [figures?.holdings.length ? "what you’ve added" : "", read.length ? "your exchanges" : ""]
            .filter(Boolean)
            .join(" and ") || undefined
        }
        title="Portfolio"
        tools={
          figures ? (
            <Tools onAdd={() => ask({ kind: "holdings" })}>
              {figures.holdings.length ? "Add holdings" : "Add your own"}
            </Tools>
          ) : null
        }
      >
        {ABOUT}
      </PageHead>
      {figures ? word : null}
      {!figures ? (
        <Unreadable />
      ) : figures.holdings.length || read.length ? (
        <Parts
          {...gainsOf(figures, currency, rates)}
          answer={rates}
          history={historyOf(figures)}
          holdings={[...holdingsFrom(figures.holdings), ...read]}
          onChange={(id) => ask(changing(figures, id))}
          today={today()}
        />
      ) : reading ? null : (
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
  rates: RatesAnswer;
}

/** Made-up holdings to change freely. Nothing here reaches the owner's own. */
export function DemoPortfolio({ start, ...rest }: DemoPortfolioProps) {
  const book = useMemo(() => demoHoldings(start), [start]);
  return (
    <BookProvider value={book}>
      <DemoHoldings start={start} {...rest} />
    </BookProvider>
  );
}

function DemoHoldings({ start, moved, shares: found, failed, rates }: DemoPortfolioProps) {
  const { live } = useAskedPrices(found?.live === true, SYMBOLS.join(","));
  const shares = found && withLive(found, live.prices);
  const figures = useFigures();
  const { ask, dialog } = useFiguresDialog(["holdings"]);
  // The samples are made for one day, which is today when they have genuine prices
  const startDay = Object.keys(start.totals).sort().at(-1)!;
  const first = new Map(start.holdings.map((each) => [each.id, each]));
  const holdings = atGenuine(
    holdingsFrom(figures?.holdings ?? []).map((each) => {
      const before = first.get(each.id);
      return {
        ...each,
        // What's known about the last day only fits the price it came with
        change: before && before.price === each.price ? (moved[each.id] ?? null) : null,
      };
    }),
    shares,
  );
  // The last point is now, at the latest prices
  const history = historyOf(figures ?? NONE).map((each, index, all) =>
    index === all.length - 1 ? { ...each, amounts: amountsOf(holdings) } : each,
  );

  return (
    <Stack gap="xl">
      <PageHead
        madeUp={
          shares
            ? `The holdings are made up. QQQ and SPY are at genuine prices from ${sourceName(shares.source)}, ${dayAndYear(shares.prices.QQQ.at)}. Every other price is made up. The exchange rates are genuine.`
            : "Every figure here is made up, apart from the exchange rates."
        }
        source={null}
        title="Portfolio"
        tools={figures ? <Tools onAdd={() => ask({ kind: "holdings" })}>Add holdings</Tools> : null}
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
        <Parts
          answer={rates}
          history={history}
          holdings={holdings}
          onChange={(id) => ask(changing(figures, id))}
          today={startDay}
        />
      ) : (
        <Unreadable />
      )}
      {dialog}
    </Stack>
  );
}

function Tools({ children, onAdd }: { children: string; onAdd: () => void }) {
  return (
    <Group gap="sm">
      <SegmentedControl
        aria-label="Show totals in"
        data={[...SHOWN]}
        onChange={(next) => shownIn.save(next as (typeof SHOWN)[number])}
        radius="xl"
        value={shownIn.use()}
      />
      <AddButton onClick={onAdd}>{children}</AddButton>
    </Group>
  );
}

function Parts(given: Omit<Shared, "lines" | "currency">) {
  const currency = shownIn.use();
  const shared: Shared = {
    ...given,
    currency,
    lines: linesOf(given.holdings, currency, given.answer.rates),
  };
  return (
    <SubPages
      label="Portfolio"
      page={ROUTES.PORTFOLIO}
      parts={{
        overview: <Overview {...shared} />,
        holdings: <HoldingsTable {...shared} />,
        risk: <Risk {...shared} />,
        history: <History {...shared} />,
      }}
    />
  );
}

function gainsOf(
  { holdings }: OwnFigures,
  currency: Currency,
  { rates }: RatesAnswer,
): Pick<Shared, "gains" | "gain"> {
  const gains = new Map(
    holdings.map((each) => {
      const made = gainOn(each);
      if (made === null || each.currency === currency) return [each.id, made];
      return [each.id, rates && cents(convert(made, each.currency, currency, rates))];
    }),
  );
  const known = [...gains.values()].filter((each) => each !== null);
  const gain = cents(known.reduce((sum, each) => sum + each, 0));
  return {
    gains,
    gain: holdings.length
      ? {
          label: "Gain on what you paid",
          value: known.length ? signedMoney(gain, currency) : "Unknown",
          tone: known.length ? toneOf(gain) : undefined,
          note: known.length
            ? `From ${known.length} of ${holdings.length} holdings you added, without exchange rate changes`
            : "Add what you paid to see it",
        }
      : undefined,
  };
}
