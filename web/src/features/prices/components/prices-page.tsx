"use client";

import { openTab, SubPages, useTab } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import {
  Badge,
  Button,
  Group,
  Paper,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { useAskedPrices } from "../hooks/use-asked-prices";
import { useChart } from "../hooks/use-chart";
import { type LivePrices, useLivePrices } from "../hooks/use-live-prices";
import { useWatchlist } from "../hooks/use-watchlist";
import {
  type ChartData,
  closeBefore,
  day,
  dayAndYear,
  dayNamed,
  dollars,
  isSample,
  pointsToDraw,
  type PriceSymbol,
  SYMBOLS,
  symbolSchema,
  time,
} from "../lib/chart-data";
import { COIN_NAMES, COINS } from "../lib/coins";
import { sourceName } from "../lib/connection";
import { pathThrough, scaleFor } from "../lib/scale";
import { MOST_QUOTES, type Share } from "../lib/shares";
import { Change, Problem } from "./change";
import { ChartPanel } from "./chart-panel";
import { ComparePanel } from "./compare-panel";
import { HistoryPanels } from "./history-panels";
import classes from "./prices-page.module.css";
import { ShareSearch } from "./share-search";
import { MyListPanel, WatchlistPanel } from "./watchlist-panel";

const FULL_NAMES: Record<PriceSymbol, string> = { QQQ: "Nasdaq-100 fund", SPY: "S&P 500 fund" };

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

/** Coins trade all day and night, so theirs are live when no share's is. They have no charts yet. */
function CoinCards({ live }: { live: LivePrices }) {
  const known = COINS.flatMap((coin) => {
    const quote = live.prices[coin]?.quote;
    return quote?.last ? [{ coin, ...quote, last: quote.last }] : [];
  });
  // The source may not have these for every account
  if (!known.length) return null;
  return (
    <SimpleGrid className="arrive" cols={2} spacing={{ base: "sm", sm: "lg" }}>
      {known.map(({ coin, last, lastAt, before }) => (
        <Paper
          aria-label={COIN_NAMES[coin]}
          className="gloss-card"
          component="section"
          key={coin}
          p="md"
          radius="lg"
        >
          <Text fw={700}>{COIN_NAMES[coin]}</Text>
          <Text className={classes.price} fw={700}>
            {dollars(last)}
          </Text>
          {before ? <Change from={before} since="since the last close" to={last} /> : null}
          {lastAt ? (
            <Text c="dimmed" size="xs">
              Last price {day(lastAt)}, {time(lastAt)} in New York
            </Text>
          ) : null}
        </Paper>
      ))}
    </SimpleGrid>
  );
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
  // A link from another page can name the share to open
  const asked = symbolSchema.safeParse(useSearchParams().get("share"));
  const [symbol, setSymbol] = useState(asked.success ? asked.data : "QQQ");
  const [name, setName] = useState("");
  const chartRef = useRef<HTMLElement>(null);
  const tab = useTab(ROUTES.MARKETS);
  const charts = { QQQ: useChart("QQQ", "1d"), SPY: useChart("SPY", "1d") };
  const data = charts.QQQ.data ?? charts.SPY.data;
  const madeUp = data !== undefined && (data.source === null || data.source === "sample");
  // Live prices need stored ones beside them, and made-up ones would make nonsense of both.
  const wanted = data !== undefined && !madeUp;
  const asks = data?.asked === true;
  const sent = useLivePrices(wanted && !asks);
  const watchlist = useWatchlist(wanted && asks);
  // What's on the page, starting with what has to be there
  const shown = new Set<string>([
    ...SYMBOLS,
    symbol,
    ...COINS,
    ...watchlist.all.map((each) => each.symbol),
  ]);
  const askedPrices = useAskedPrices(wanted && asks, [...shown].slice(0, MOST_QUOTES).join(","));
  const { live, tryAgain } = asks ? askedPrices : sent;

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
              <CoinCards live={live} />

              <ChartPanel
                // Another share starts from its latest prices
                key={symbol}
                live={live}
                ref={chartRef}
                symbol={symbol}
                title={
                  <>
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
                  </>
                }
              />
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
