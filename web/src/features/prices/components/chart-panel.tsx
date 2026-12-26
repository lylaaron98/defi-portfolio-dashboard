"use client";

import {
  ActionIcon,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Skeleton,
  Stack,
  Text,
} from "@mantine/core";
import { useFocusTrap, useMergedRef } from "@mantine/hooks";
import { IconMaximize, IconX } from "@tabler/icons-react";
import { type CSSProperties, type ReactNode, type Ref, useEffect, useMemo, useState } from "react";
import { useCandles } from "../hooks/use-candles";
import { useDrawings } from "../hooks/use-drawings";
import { useFullScreen } from "../hooks/use-full-screen";
import type { LivePrices } from "../hooks/use-live-prices";
import {
  allBars,
  candles as candlesOf,
  firstOf,
  lengthOf,
  type Size,
  SIZE_FOR,
  SIZE_NAMES,
  SIZES,
} from "../lib/candles";
import { dollars, type Range, RANGES } from "../lib/chart-data";
import { chartStyle } from "../lib/chart-style";
import { tooEarly } from "../lib/drawings";
import { signalsOf, strategy as strategyOf, worksOn } from "../lib/strategies";
import { pricesOf, study, STUDY_NAMES } from "../lib/studies";
import { CandleChart } from "./candle-chart";
import { Change, Problem } from "./change";
import classes from "./chart-panel.module.css";
import { ChartTools, DrawingTools, StrategyNote } from "./chart-tools";

const RANGE_NAMES: Record<Range, string> = {
  "1d": "1D",
  "1w": "1W",
  "1m": "1M",
  "6m": "6M",
  "1y": "1Y",
  "2y": "2Y",
};

/** Older prices are read for a calculation that needs them, up to this many times. */
const MOST_STRETCHES = 5;

/** While a market moves, a source that's asked has a new minute every minute. */
const SOON = 60_000;
const LATER = 10 * 60_000;

interface View {
  size: Size;
  /** Null once a candle length is picked, which shows as many as fit. */
  range: Range | null;
}

export function ChartPanel({
  symbol,
  live,
  title,
  ref,
}: {
  symbol: string;
  live: LivePrices;
  title: ReactNode;
  ref: Ref<HTMLElement>;
}) {
  const style = chartStyle.use();
  const [view, setView] = useState<View>({ size: SIZE_FOR["1d"], range: "1d" });
  const { part, full, setFull } = useFullScreen();
  const trap = useFocusTrap(full);
  const { size, range } = view;
  const [drawing, setDrawing] = useState(false);

  return (
    <Paper
      aria-label={full ? `${symbol} chart, full screen` : undefined}
      aria-modal={full || undefined}
      className={`glass-panel arrive ${classes.panel}`}
      component="section"
      data-full={full || undefined}
      p={{ base: "md", sm: "xl" }}
      radius="28px"
      ref={useMergedRef(ref, part, trap)}
      role={full ? "dialog" : undefined}
      style={{ "--order": 1 } as CSSProperties}
    >
      <div className={classes.head}>
        <Group className={classes.title} gap="sm">
          {title}
        </Group>
        <SegmentedControl
          aria-label="Time range"
          className={classes.ranges}
          data={RANGES.map((value) => ({ value, label: RANGE_NAMES[value] }))}
          onChange={(next) => next && setView({ size: SIZE_FOR[next], range: next })}
          radius="xl"
          size="xs"
          // Nothing is picked once a candle length is
          value={range ?? ""}
        />
        <div className={classes.sizes}>
          <SegmentedControl
            aria-label="How long each candle covers"
            data={SIZE_NAMES.map((value) => ({ value, label: SIZES[value].label }))}
            onChange={(next) => setView({ size: next, range: null })}
            radius="xl"
            size="xs"
            value={size}
          />
        </div>
        <Group className={classes.drawn} gap="xs">
          <SegmentedControl
            aria-label="How prices are drawn"
            data={[
              { value: "candles", label: "Candles" },
              { value: "line", label: "Line" },
            ]}
            onChange={(next) => chartStyle.save({ ...style, candles: next === "candles" })}
            radius="xl"
            size="xs"
            value={style.candles ? "candles" : "line"}
          />
          <ChartTools drawing={drawing} onDraw={() => setDrawing(!drawing)} />
        </Group>
        <ActionIcon
          aria-label={full ? "Leave full screen" : "Full screen"}
          className={classes.fill}
          onClick={() => setFull(!full)}
          radius="xl"
          size="lg"
          variant="light"
        >
          {full ? <IconX size={18} /> : <IconMaximize size={18} />}
        </ActionIcon>
      </div>
      <Prices
        drawing={drawing}
        full={full}
        // What's in hand belongs to one share
        key={symbol}
        live={live}
        onDrawing={setDrawing}
        onView={setView}
        symbol={symbol}
        view={view}
      />
    </Paper>
  );
}

function Prices({
  symbol,
  view,
  live,
  full,
  drawing,
  onDrawing,
  onView,
}: {
  symbol: string;
  view: View;
  live: LivePrices;
  full: boolean;
  /** True while the drawing tools are out. */
  drawing: boolean;
  onDrawing: (out: boolean) => void;
  onView: (view: View) => void;
}) {
  const style = chartStyle.use();
  const every = live.moving && SIZES[view.size].minutes !== null ? SOON : LATER;
  const {
    data,
    dataUpdatedAt,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isPlaceholderData,
  } = useCandles(symbol, SIZES[view.size].base, every);
  // Until the new prices arrive, the old chart keeps its own view
  const [ready, setReady] = useState(view);
  if (!isPlaceholderData && ready !== view) setReady(view);
  const { size, range } = isPlaceholderData ? ready : view;
  const covers = SIZES[size].covers;

  const bars = useMemo(() => allBars(data?.pages ?? []), [data]);
  const drawn = useMemo(() => candlesOf(bars, size), [bars, size]);
  const drawings = useDrawings(symbol);

  const { strategy } = style;
  const prices = useMemo(() => pricesOf(bars, drawn, size), [bars, drawn, size]);
  const studies = useMemo(() => {
    const wanted: string[] = [...style.studies, ...(strategy ? strategyOf(strategy).studies : [])];
    return STUDY_NAMES.filter((name) => wanted.includes(name)).map((name) => ({
      name,
      lines: study(name).lines(prices),
    }));
  }, [style.studies, strategy, prices]);
  const signals = useMemo(
    () => (strategy ? signalsOf(strategy, prices, dataUpdatedAt / 1000) : []),
    [strategy, prices, dataUpdatedAt],
  );

  const daily = SIZES[size].minutes === null;
  const empty = studies
    .filter(({ lines }) => lines.every(({ values }) => values.every((value) => value === null)))
    .map(({ name }) => study(name));
  // A few more candles than it takes, so there's something to see
  const short =
    drawn.length < 2 * Math.max(0, ...studies.map(({ name }) => study(name).needs)) ||
    empty.some(({ withinDay }) => !daily || !withinDay);
  const further = short && hasNextPage && (data?.pages.length ?? 0) < MOST_STRETCHES;
  const waiting = isFetchingNextPage || isFetchNextPageError || isPlaceholderData;
  useEffect(() => {
    if (further && !waiting) void fetchNextPage({ cancelRefetch: false });
  }, [further, waiting, fetchNextPage]);

  if (error && !data) {
    return (
      <Stack gap="xs" mih={240} mt="md" role="alert">
        <Text fw={700}>No {symbol} chart to show</Text>
        <Text c="dimmed" size="sm">
          <Problem text={error.message} />
        </Text>
      </Stack>
    );
  }
  if (!data || !drawn.length) return <Skeleton className={classes.wait} radius="xl" />;

  const quote = live.prices[symbol]?.quote;
  return (
    <div className={classes.prices}>
      {quote?.last ? (
        <Group className={classes.now} gap="xs">
          <Text className="figures" fw={700}>
            {dollars(quote.last)}
          </Text>
          {quote.before ? (
            <Change from={quote.before} since="since the last 16:00" to={quote.last} />
          ) : null}
        </Group>
      ) : null}
      {strategy ? (
        <StrategyNote
          candles={drawn}
          daily={daily}
          name={strategy}
          onShorter={() => onView({ size: "5m", range: "1d" })}
          signals={signals}
          works={worksOn(strategyOf(strategy), size)}
        />
      ) : null}
      {drawing || drawings.selected ? (
        <DrawingTools
          drawings={drawings}
          onClose={() => {
            drawings.pick(null);
            onDrawing(false);
          }}
        />
      ) : null}
      <CandleChart
        candles={drawn}
        daily={daily}
        drawings={drawings}
        full={full}
        length={lengthOf(size)}
        line={!style.candles}
        live={quote?.last}
        loading={isPlaceholderData}
        name={symbol}
        onNearStart={() => {
          if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError && !isPlaceholderData) {
            // Moving the chart calls this many times in a row
            void fetchNextPage({ cancelRefetch: false });
          }
        }}
        signals={signals}
        studies={studies}
        view={{ key: `${size} ${range}`, first: range ? firstOf(drawn, range) : undefined }}
      />
      {empty.length && !further && !isPlaceholderData ? (
        <Text c="dimmed" size="xs">
          Nothing to draw for {empty.map(({ label }) => label).join(", ")}:{" "}
          {daily && empty.every(({ withinDay }) => withinDay)
            ? "pick candles shorter than a day."
            : "these prices don’t have enough to work it out."}
        </Text>
      ) : null}
      {drawings.list.some((each) => tooEarly(each, drawn, lengthOf(size))) ? (
        <Text c="dimmed" size="xs">
          Something you drew starts before these candles. Go back, or pick longer ones, to see it.
        </Text>
      ) : null}
      {isFetchNextPageError ? (
        <Group gap="sm" role="alert">
          <Text c="dimmed" size="sm">
            Older prices didn’t load.
          </Text>
          <Button onClick={() => fetchNextPage()} radius="xl" size="xs" variant="light">
            Try again
          </Button>
        </Group>
      ) : null}
      <Text c="dimmed" className={classes.turn} size="xs">
        Turn your phone sideways for a wider chart.
      </Text>
      <Text c="dimmed" className={classes.note} size="xs">
        New York time. Each candle covers {covers}, and is green when the price rose in it. The last
        one can still be growing. Drag to go back, and pinch or use the buttons to zoom. With a
        mouse, click the chart first, then scroll. Chart by{" "}
        <a href="https://www.tradingview.com/" rel="noreferrer" target="_blank">
          TradingView
        </a>{" "}
        Lightweight Charts™, Copyright © 2025 TradingView, Inc.
      </Text>
    </div>
  );
}
