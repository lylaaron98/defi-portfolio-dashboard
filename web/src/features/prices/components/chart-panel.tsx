"use client";

import {
  ActionIcon,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Skeleton,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { useFocusTrap, useMergedRef } from "@mantine/hooks";
import { IconMaximize, IconX } from "@tabler/icons-react";
import { type CSSProperties, type ReactNode, type Ref, useMemo, useState } from "react";
import { useCandles } from "../hooks/use-candles";
import { useFullScreen } from "../hooks/use-full-screen";
import type { LivePrices } from "../hooks/use-live-prices";
import {
  allBars,
  averages,
  candles as candlesOf,
  firstOf,
  type Size,
  SIZE_FOR,
  SIZE_NAMES,
  SIZES,
} from "../lib/candles";
import { dollars, type Range, RANGES } from "../lib/chart-data";
import { chartStyle } from "../lib/chart-style";
import { CandleChart } from "./candle-chart";
import { Change, Problem } from "./change";
import classes from "./chart-panel.module.css";

const RANGE_NAMES: Record<Range, string> = {
  "1d": "1D",
  "1w": "1W",
  "1m": "1M",
  "6m": "6M",
  "1y": "1Y",
  "2y": "2Y",
};

const AVERAGES = [20, 50];
const NONE: { name: string; values: (number | null)[] }[] = [];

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
        <Group className={classes.drawn} gap="md" wrap="nowrap">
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
          <Switch
            checked={style.averages}
            label="Averages"
            onChange={({ currentTarget }) =>
              chartStyle.save({ ...style, averages: currentTarget.checked })
            }
            size="sm"
          />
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
      <Prices full={full} live={live} symbol={symbol} view={view} />
    </Paper>
  );
}

function Prices({
  symbol,
  view,
  live,
  full,
}: {
  symbol: string;
  view: View;
  live: LivePrices;
  full: boolean;
}) {
  const style = chartStyle.use();
  const every = live.moving && SIZES[view.size].minutes !== null ? SOON : LATER;
  const {
    data,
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
  const lines = useMemo(
    () =>
      style.averages
        ? AVERAGES.map((count) => ({
            name: `Average of the last ${count} candles`,
            values: averages(drawn, count),
          }))
        : NONE,
    [drawn, style.averages],
  );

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
      <CandleChart
        averages={lines}
        candles={drawn}
        daily={SIZES[size].minutes === null}
        full={full}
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
        view={{ key: `${size} ${range}`, first: range ? firstOf(drawn, range) : undefined }}
      />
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
