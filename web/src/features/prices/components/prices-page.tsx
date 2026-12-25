"use client";

import { ROUTES } from "@/lib/constants/routes";
import {
  Badge,
  Button,
  Code,
  Group,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import Link from "next/link";
import { type CSSProperties, useState } from "react";
import { useAskedPrices } from "../hooks/use-asked-prices";
import { useChart } from "../hooks/use-chart";
import { type LivePrices, useLivePrices } from "../hooks/use-live-prices";
import {
  type ChartData,
  closeBefore,
  day,
  dayAndYear,
  dayNamed,
  dollars,
  percent,
  pointsToDraw,
  type PriceSymbol,
  type Range,
  RANGES,
  SYMBOLS,
  time,
} from "../lib/chart-data";
import { sourceName } from "../lib/connection";
import { pathThrough, scaleFor } from "../lib/scale";
import { PriceChart } from "./price-chart";
import classes from "./prices-page.module.css";

const RANGE_NAMES: Record<Range, string> = {
  "1d": "1D",
  "1w": "1W",
  "1m": "1M",
  "6m": "6M",
  "1y": "1Y",
  "2y": "2Y",
};

const FULL_NAMES: Record<PriceSymbol, string> = { QQQ: "Nasdaq-100 fund", SPY: "S&P 500 fund" };

function Change({ from, to, since }: { from: number; to: number; since: string }) {
  const { change, text } = percent(from, to);
  return (
    <Text size="sm">
      <Text
        c={change > 0 ? "var(--app-gain)" : change < 0 ? "var(--app-loss)" : undefined}
        fw={600}
        span
      >
        {text}
      </Text>{" "}
      <Text c="dimmed" span>
        {since}
      </Text>
    </Text>
  );
}

/** A message from the engine, with its commands set apart. */
function Problem({ text }: { text: string }) {
  return (
    <>
      {text.split("`").map((part, index) =>
        index % 2 ? (
          <Code key={index} style={{ whiteSpace: "nowrap" }}>
            {part}
          </Code>
        ) : (
          part
        ),
      )}
    </>
  );
}

function SymbolCard({
  symbol,
  live,
  current,
  onPick,
}: {
  symbol: PriceSymbol;
  live: LivePrices;
  current: boolean;
  onPick: () => void;
}) {
  const { data, error } = useChart(symbol, "1d");
  const now = live.prices[symbol];

  let content = <Skeleton className={classes.cardWait} radius="lg" />;
  if (error && !data) {
    content = (
      <Text c="dimmed" size="sm">
        No prices to show
      </Text>
    );
  } else if (data) {
    const points = pointsToDraw(data, "1d", now?.trail ?? []);
    const last = points[points.length - 1];
    const before = closeBefore(data, last.at);
    content = (
      <>
        <Text className={classes.price} fw={700}>
          {dollars(last.price)}
        </Text>
        {before ? (
          <Change
            from={before.price}
            since={`since 16:00 on ${dayNamed(before.day)}`}
            to={last.price}
          />
        ) : null}
        <svg aria-hidden className={classes.spark} preserveAspectRatio="none" viewBox="0 0 100 100">
          <path d={pathThrough(points, scaleFor(points.map(({ price }) => price)))} />
        </svg>
        <Text c="dimmed" size="xs">
          {last.live ? `Live, last trade ${time(last.at)}` : `${day(last.at)}, ${time(last.at)}`}
        </Text>
        {last.live && now?.quote.bid && now.quote.ask ? (
          <Text c="dimmed" className="figures" size="xs">
            Bid {dollars(now.quote.bid)}, ask {dollars(now.quote.ask)}
          </Text>
        ) : null}
      </>
    );
  }

  return (
    <UnstyledButton
      aria-pressed={current}
      className={`${classes.card} gloss-card card-hover-lift`}
      onClick={onPick}
    >
      <Text className={classes.name} fw={700} translate="no">
        {symbol}{" "}
        <Text c="dimmed" fw={400} size="sm" span>
          {FULL_NAMES[symbol]}
        </Text>
      </Text>
      {content}
    </UnstyledButton>
  );
}

function ChartPanel({
  symbol,
  range,
  live,
}: {
  symbol: PriceSymbol;
  range: Range;
  live: LivePrices;
}) {
  const { data, error, isPlaceholderData } = useChart(symbol, range);
  // Until the new range arrives, the old chart keeps its own labels.
  const [drawn, setDrawn] = useState(range);
  if (!isPlaceholderData && drawn !== range) setDrawn(range);

  if (error && !data) {
    return (
      <Stack gap="xs" mih={240} role="alert">
        <Text fw={700}>No {symbol} chart to show</Text>
        <Text c="dimmed" size="sm">
          <Problem text={error.message} />
        </Text>
      </Stack>
    );
  }
  if (!data) return <Skeleton className={classes.chartWait} radius="xl" />;

  const shown = isPlaceholderData ? drawn : range;
  const points = pointsToDraw(data, shown, live.prices[symbol]?.trail ?? []);
  const last = points[points.length - 1];
  const before = shown === "1d" ? closeBefore(data, last.at) : undefined;
  const [startsAt, opened] = data.bars[0];
  const drawnPrices = points.map(({ price }) => price);
  const highest = data.bars.reduce((most, bar) => Math.max(most, bar[2]), Math.max(...drawnPrices));
  const lowest = data.bars.reduce(
    (least, bar) => Math.min(least, bar[3]),
    Math.min(...drawnPrices),
  );

  return (
    <Stack gap={4}>
      <Group gap="xs" justify="space-between">
        <Change
          from={before?.price ?? opened}
          since={
            before
              ? `since 16:00 on ${dayNamed(before.day)}`
              : `since ${shown === "1d" ? time(startsAt) : dayAndYear(startsAt)}`
          }
          to={last.price}
        />
        <Text c="dimmed" className="figures" size="sm">
          High {dollars(highest)}, low {dollars(lowest)}
        </Text>
      </Group>
      <PriceChart
        base={
          before && { price: before.price, label: `the 16:00 price on ${dayNamed(before.day)}` }
        }
        loading={isPlaceholderData}
        name={symbol}
        points={points}
        range={shown}
      />
    </Stack>
  );
}

function LiveBadge({ status }: { status: LivePrices["status"] }) {
  const { color, text } = {
    starting: { color: "gray", text: "Waiting for live prices" },
    live: { color: "teal", text: "Live" },
    off: { color: "gray", text: "Live prices off" },
    stopped: { color: "red", text: "Live prices stopped" },
  }[status];
  return (
    <Badge color={color} radius="xl" role="status" size="lg" variant="light">
      {text}
    </Badge>
  );
}

/** Says where the prices come from. */
function origin(data: ChartData | undefined) {
  if (!data) return "Prices for QQQ and SPY.";
  if (data.source === null) return "How the price charts work. Every price here is made up.";
  const last = data.bars[data.bars.length - 1][0];
  if (data.source === "sample") {
    return `The engine is using its made-up sample prices, up to ${dayAndYear(last)}.`;
  }
  return `Past prices from ${sourceName(data.source)}, up to ${dayAndYear(last)}. Only you can see these.`;
}

/** `connect` is a source this visitor could see real prices from, and hasn't connected yet. */
export function PricesPage({ connect = null }: { connect?: string | null }) {
  const [symbol, setSymbol] = useState<PriceSymbol>("QQQ");
  const [range, setRange] = useState<Range>("1d");
  const charts = { QQQ: useChart("QQQ", "1d"), SPY: useChart("SPY", "1d") };
  const data = charts[symbol].data ?? charts.QQQ.data ?? charts.SPY.data;
  const madeUp = data !== undefined && (data.source === null || data.source === "sample");
  // Live prices need stored ones beside them, and made-up ones would make nonsense of both.
  const wanted = data !== undefined && !madeUp;
  const asks = data?.asked === true;
  const sent = useLivePrices(wanted && !asks);
  const asked = useAskedPrices(wanted && asks);
  const { live, tryAgain } = asks ? asked : sent;

  return (
    <Stack gap="xl">
      <Stack className="arrive" gap={4}>
        <Group gap="sm">
          <Title order={1}>Markets</Title>
          {madeUp ? (
            <Badge radius="xl" size="lg" variant="light">
              Sample data
            </Badge>
          ) : null}
          {data && !madeUp ? <LiveBadge status={live.status} /> : null}
        </Group>
        <Text c="dimmed" className={classes.origin} maw={620} size="sm">
          {origin(data)}
        </Text>
        {connect ? (
          <Group gap="sm" mt="xs">
            <Button component={Link} href={ROUTES.SETTINGS} radius="xl" size="xs" variant="light">
              Connect {sourceName(connect)}
            </Button>
            <Text c="dimmed" size="sm">
              for real prices that only you can see
            </Text>
          </Group>
        ) : null}
        {live.problem ? (
          <Group gap="sm">
            <Text c="dimmed" size="sm">
              <Problem text={live.problem} />
            </Text>
            {live.status === "stopped" ? (
              <Button onClick={tryAgain} radius="xl" size="xs" variant="light">
                Try again
              </Button>
            ) : null}
          </Group>
        ) : null}
      </Stack>

      <SimpleGrid className="arrive" cols={2} spacing={{ base: "sm", sm: "lg" }}>
        {SYMBOLS.map((each) => (
          <SymbolCard
            current={each === symbol}
            key={each}
            live={live}
            onPick={() => setSymbol(each)}
            symbol={each}
          />
        ))}
      </SimpleGrid>

      <Paper
        className="glass-panel arrive"
        component="section"
        p={{ base: "md", sm: "xl" }}
        radius="28px"
        style={{ "--order": 1 } as CSSProperties}
      >
        <Stack gap="md">
          <Group justify="space-between">
            <Title order={2} size="h3" translate="no">
              {symbol}
            </Title>
            <SegmentedControl
              aria-label="Time range"
              className={classes.ranges}
              data={RANGES.map((value) => ({ value, label: RANGE_NAMES[value] }))}
              onChange={setRange}
              radius="xl"
              value={range}
            />
          </Group>
          <ChartPanel key={symbol} live={live} range={range} symbol={symbol} />
        </Stack>
      </Paper>
    </Stack>
  );
}
