"use client";

import { openTab, SubPages, useTab } from "@/components/page/sub-pages";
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
  Switch,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import Link from "next/link";
import { type CSSProperties, useRef, useState } from "react";
import { useAskedPrices } from "../hooks/use-asked-prices";
import { useChart } from "../hooks/use-chart";
import { type LivePrices, useLivePrices } from "../hooks/use-live-prices";
import { useWatchlist } from "../hooks/use-watchlist";
import { averages, candles } from "../lib/candles";
import {
  type Bar,
  type ChartData,
  closeBefore,
  day,
  dayAndYear,
  dayNamed,
  dollars,
  isSample,
  percent,
  pointsToDraw,
  type PriceSymbol,
  type Range,
  RANGES,
  SYMBOLS,
  time,
} from "../lib/chart-data";
import { chartStyle } from "../lib/chart-style";
import { sourceName } from "../lib/connection";
import { pathThrough, scaleFor } from "../lib/scale";
import { MOST_QUOTES, type Share } from "../lib/shares";
import { ComparePanel } from "./compare-panel";
import { HistoryPanels } from "./history-panels";
import { PriceChart } from "./price-chart";
import classes from "./prices-page.module.css";
import { ShareSearch } from "./share-search";
import { MyListPanel, WatchlistPanel } from "./watchlist-panel";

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

const AVERAGES = [20, 50];

/** How long an average looks back, counting only the time markets are open. */
function averaged(count: number, minutes: number | null) {
  if (minutes === null) return `${count} days`;
  const all = count * minutes;
  return all % 60 ? `${all} minutes` : `${all / 60} trading hours`;
}

function ChartPanel({ symbol, range, live }: { symbol: string; range: Range; live: LivePrices }) {
  const style = chartStyle.use();
  const { data, error, isPlaceholderData } = useChart(symbol, range);
  // Until the new range arrives, the old chart keeps its own labels.
  const [ready, setReady] = useState(range);
  if (!isPlaceholderData && ready !== range) setReady(range);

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

  const shown = isPlaceholderData ? ready : range;
  const trail = live.prices[symbol]?.trail ?? [];
  const points = pointsToDraw(data, shown, trail);
  const drawn = style.candles ? candles(data.bars, data.minutes) : null;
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
        averages={
          style.averages
            ? AVERAGES.map((count) => ({
                name: `Average of the last ${averaged(count, data.minutes)}`,
                values: spreadOver(averages(data.bars, count), data.bars, drawn?.bars),
              }))
            : undefined
        }
        base={
          before && { price: before.price, label: `the 16:00 price on ${dayNamed(before.day)}` }
        }
        candles={drawn?.bars}
        loading={isPlaceholderData}
        name={symbol}
        note={
          drawn
            ? `Each candle covers ${drawn.covers}, and is green when the price rose in it.${
                last.live ? " A live price joins once its time has ended." : ""
              }`
            : undefined
        }
        points={drawn ? drawn.bars.map(([at, , , , price]) => ({ at, price })) : points}
        range={shown}
      />
    </Stack>
  );
}

/** An average for each candle: the one at the last bar the candle covers. */
function spreadOver(values: (number | null)[], bars: Bar[], joined?: Bar[]) {
  if (!joined || joined.length === bars.length) return values;
  let place = 0;
  return joined.map((_, index) => {
    const next = joined[index + 1]?.[0] ?? Infinity;
    while (place + 1 < bars.length && bars[place + 1][0] < next) place++;
    return values[place];
  });
}

/** Its light pulses while prices are moving, and stays still when the market is quiet. */
function LiveBadge({ live: { status, moving } }: { live: LivePrices }) {
  const { color, text } = {
    starting: { color: "gray", text: "Waiting for live prices" },
    live: { color: "teal", text: "Live" },
    off: { color: "gray", text: "Live prices off" },
    stopped: { color: "red", text: "Live prices stopped" },
  }[status];
  return (
    <Badge
      className={status === "live" ? classes.live : undefined}
      color={color}
      data-moving={moving || undefined}
      leftSection={status === "live" ? <span className={classes.light} /> : undefined}
      radius="xl"
      role="status"
      size="lg"
      variant="light"
    >
      {text}
    </Badge>
  );
}

/** Says where the prices come from. */
function origin(data: ChartData | undefined) {
  if (!data) return "Prices for QQQ and SPY.";
  if (data.source === null) return "How the price charts work. Every price here is made up.";
  const last = data.bars[data.bars.length - 1][0];
  if (data.asked) return `Prices from ${sourceName(data.source)}. Only you can see these.`;
  if (data.source === "sample") {
    return `The engine is using its made-up sample prices, up to ${dayAndYear(last)}.`;
  }
  return `Past prices from ${sourceName(data.source)}, up to ${dayAndYear(last)}. Only you can see these.`;
}

/** `connect` is a source this visitor could see real prices from, and hasn't connected yet. */
export function PricesPage({ connect = null }: { connect?: string | null }) {
  const [symbol, setSymbol] = useState("QQQ");
  const [name, setName] = useState("");
  const chartRef = useRef<HTMLElement>(null);
  const [range, setRange] = useState<Range>("1d");
  const tab = useTab(ROUTES.MARKETS);
  const style = chartStyle.use();
  const charts = { QQQ: useChart("QQQ", "1d"), SPY: useChart("SPY", "1d") };
  const data = charts.QQQ.data ?? charts.SPY.data;
  const madeUp = data !== undefined && (data.source === null || data.source === "sample");
  // Live prices need stored ones beside them, and made-up ones would make nonsense of both.
  const wanted = data !== undefined && !madeUp;
  const asks = data?.asked === true;
  const sent = useLivePrices(wanted && !asks);
  const watchlist = useWatchlist(wanted && asks);
  // What's on the page, starting with what has to be there
  const shown = new Set<string>([...SYMBOLS, symbol, ...watchlist.all.map((each) => each.symbol)]);
  const asked = useAskedPrices(wanted && asks, [...shown].slice(0, MOST_QUOTES).join(","));
  const { live, tryAgain } = asks ? asked : sent;

  const pick = (share: Share) => {
    setSymbol(share.symbol);
    setName(share.name);
    // On a phone the chart can be far above what was picked
    if (tab === "chart") chartRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  const share = { symbol, name: isSample(symbol) ? FULL_NAMES[symbol] : name };
  const kept = watchlist.own.some((each) => each.symbol === symbol);

  const pickFromList = (picked: Share) => {
    pick(picked);
    openTab(ROUTES.MARKETS, "chart");
  };

  const search = asks ? <ShareSearch label="Look up a US share or fund" onPick={pick} /> : null;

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
          {data && !madeUp ? <LiveBadge live={live} /> : null}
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

      <SubPages
        label="Markets"
        page={ROUTES.MARKETS}
        parts={{
          chart: (
            <>
              {search}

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
                className={`glass-panel arrive ${classes.chart}`}
                component="section"
                p={{ base: "md", sm: "xl" }}
                radius="28px"
                ref={chartRef}
                style={{ "--order": 1 } as CSSProperties}
              >
                <Stack gap="md">
                  <Group justify="space-between">
                    <Group gap="sm">
                      <Title order={2} size="h3" translate="no">
                        {symbol}{" "}
                        {asks ? (
                          <Text c="dimmed" fw={400} size="sm" span>
                            {share.name}
                          </Text>
                        ) : null}
                      </Title>
                      {asks ? (
                        <Button
                          onClick={() => watchlist.keep(share, !kept)}
                          radius="xl"
                          size="xs"
                          variant="light"
                        >
                          {kept ? "Remove from my list" : "Add to my list"}
                        </Button>
                      ) : null}
                      {asks && kept ? (
                        <Button
                          onClick={() => openTab(ROUTES.MARKETS, "mine")}
                          radius="xl"
                          size="xs"
                          variant="subtle"
                        >
                          See my list
                        </Button>
                      ) : null}
                    </Group>
                    <SegmentedControl
                      aria-label="Time range"
                      className={classes.ranges}
                      data={RANGES.map((value) => ({ value, label: RANGE_NAMES[value] }))}
                      onChange={setRange}
                      radius="xl"
                      value={range}
                    />
                  </Group>
                  <Group gap="lg">
                    <SegmentedControl
                      aria-label="How prices are drawn"
                      data={[
                        { value: "line", label: "Line" },
                        { value: "candles", label: "Candles" },
                      ]}
                      onChange={(next) =>
                        chartStyle.save({ ...style, candles: next === "candles" })
                      }
                      radius="xl"
                      size="xs"
                      value={style.candles ? "candles" : "line"}
                    />
                    <Switch
                      checked={style.averages}
                      label="Average lines"
                      onChange={({ currentTarget }) =>
                        chartStyle.save({ ...style, averages: currentTarget.checked })
                      }
                      size="sm"
                    />
                  </Group>
                  <ChartPanel key={symbol} live={live} range={range} symbol={symbol} />
                </Stack>
              </Paper>
            </>
          ),
          compare: (
            <ComparePanel
              asks={asks}
              known={watchlist.all}
              // Starts again from the share picked on the other tabs
              key={symbol}
              symbol={symbol}
            />
          ),
          history: (
            <>
              {search}
              <HistoryPanels asks={asks} onPick={setSymbol} symbol={symbol} />
            </>
          ),
          mine:
            wanted && asks ? (
              <MyListPanel
                live={live}
                onPick={pickFromList}
                picked={symbol}
                watchlist={watchlist}
              />
            ) : null,
          watchlist:
            wanted && data.source && asks ? (
              <WatchlistPanel
                live={live}
                onPick={pickFromList}
                picked={symbol}
                source={sourceName(data.source)}
                watchlist={watchlist}
              />
            ) : null,
        }}
      />
    </Stack>
  );
}
