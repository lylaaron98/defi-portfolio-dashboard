"use client";

import { PageHead } from "@/components/page/page-head";
import { SubPages, useTab } from "@/components/page/sub-pages";
import { ShareSearch } from "@/features/prices/components/share-search";
import { ROUTES } from "@/lib/constants/routes";
import { askSite } from "@/features/prices/lib/ask-site";
import { day, time } from "@/features/prices/lib/chart-data";
import { sourceName } from "@/features/prices/lib/connection";
import { Button, Group, Skeleton, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useSentChain } from "../hooks/use-sent-chain";
import { type LiveChain, liveChainSchema } from "../lib/types";
import { ChainView } from "./chain-view";
import { StrategiesView } from "./strategies-view";
import { TypedCost } from "./typed-cost";
import { VolatilityView } from "./volatility-view";

/** Each time asks for several things, so this is slower than for a share's price. */
const EVERY = 15_000;
/** While prices are sent as they change, only which strikes are nearest has to be asked for. */
const SENT = 60_000;

type SharedProps = Pick<ComponentProps<typeof ChainView>, "chain" | "dates" | "expiry" | "onDate">;

/** Real calls and puts on any US share, for the admin whose own source gives them. */
export function LiveOptions({ source }: { source: string }) {
  const [symbol, setSymbol] = useState("QQQ");
  const [date, setDate] = useState<string | null>(null);
  // The cost check has its own prices, so nothing is asked for while it's open
  const needed = useTab(ROUTES.OPTIONS) !== "cost";
  const [sent, setSent] = useState(false);
  const {
    data: asked,
    error,
    refetch,
    isFetching,
    isPlaceholderData,
  } = useQuery({
    queryKey: ["options", symbol, date],
    queryFn: ({ signal }) =>
      askSite(
        `/api/prices/options?${new URLSearchParams({ symbol, ...(date && { date }) })}`,
        liveChainSchema,
        signal,
      ),
    enabled: needed,
    // One failure can pass by itself. After a second, nothing old is left looking current
    retry: 1,
    refetchInterval: ({ state }) =>
      state.status === "error" || !needed ? false : sent ? SENT : EVERY,
    gcTime: 0,
    placeholderData: (before) => (before?.symbol === symbol ? before : undefined),
  });

  const { chain: data, live } = useSentChain(asked, needed && !isPlaceholderData && !error);
  if (live !== sent) setSent(live);

  /** What a part shows once there are prices, or why there aren't any. */
  const withPrices = (show: (shared: SharedProps, chain: LiveChain) => ReactNode) => (
    <>
      <ShareSearch
        label="Look up a US share or fund"
        onPick={(share) => {
          setSymbol(share.symbol);
          setDate(null);
        }}
      />
      {error ? (
        <Group gap="sm" role="alert">
          <Text size="sm">
            No {symbol} options to show. {error.message}
          </Text>
          <Button
            loading={isFetching}
            onClick={() => void refetch()}
            radius="xl"
            size="xs"
            variant="light"
          >
            Try again
          </Button>
        </Group>
      ) : data ? (
        <div aria-busy={isPlaceholderData} style={{ opacity: isPlaceholderData ? 0.5 : 1 }}>
          <Stack gap="xl">
            {show(
              { chain: data, dates: data.expiries, expiry: data.expiry, onDate: setDate },
              data,
            )}
          </Stack>
        </div>
      ) : (
        <Skeleton height={420} radius="xl" />
      )}
    </>
  );

  return (
    <Stack gap="xl">
      <PageHead source={sourceName(source)} title="Options">
        Calls and puts on any US share or fund, and what each would have to do to pay off. Only you
        can see these.
      </PageHead>
      <SubPages
        label="Options"
        page={ROUTES.OPTIONS}
        parts={{
          chain: withPrices((shared, { at }) => (
            <ChainView
              {...shared}
              note={`These are the strikes nearest the share price. Prices are ${live ? "sent as they change" : "asked for again every 15 seconds"}.`}
              when={`${day(at)}, ${time(at)} in New York`}
            />
          )),
          strategies: withPrices((shared) => <StrategiesView {...shared} />),
          volatility: withPrices((shared) => <VolatilityView {...shared} />),
          cost: <TypedCost />,
        }}
      />
    </Stack>
  );
}
