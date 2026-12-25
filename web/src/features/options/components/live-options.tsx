"use client";

import { PageHead } from "@/components/page/page-head";
import { ShareSearch } from "@/features/prices/components/share-search";
import { askSite } from "@/features/prices/lib/ask-site";
import { day, time } from "@/features/prices/lib/chart-data";
import { sourceName } from "@/features/prices/lib/connection";
import { Button, Group, Skeleton, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { liveChainSchema } from "../lib/types";
import { ChainView } from "./chain-view";
import { TypedCost } from "./typed-cost";

/** Each time asks for several things, so this is slower than for a share's price. */
const EVERY = 15_000;

/** Real calls and puts on any US share, for the admin whose own source gives them. */
export function LiveOptions({ source }: { source: string }) {
  const [symbol, setSymbol] = useState("QQQ");
  const [date, setDate] = useState<string | null>(null);
  const { data, error, refetch, isFetching, isPlaceholderData } = useQuery({
    queryKey: ["options", symbol, date],
    queryFn: ({ signal }) =>
      askSite(
        `/api/prices/options?${new URLSearchParams({ symbol, ...(date && { date }) })}`,
        liveChainSchema,
        signal,
      ),
    // One failure can pass by itself. After a second, nothing old is left looking current
    retry: 1,
    refetchInterval: ({ state }) => (state.status === "error" ? false : EVERY),
    gcTime: 0,
    placeholderData: (before) => (before?.symbol === symbol ? before : undefined),
  });

  return (
    <Stack gap="xl">
      <PageHead source={sourceName(source)} title="Options">
        Calls and puts on any US share or fund, and what each would have to do to pay off. Only you
        can see these.
      </PageHead>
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
            <ChainView
              chain={data}
              dates={data.expiries}
              expiry={data.expiry}
              note="These are the strikes nearest the share price, asked for again every 15 seconds."
              onDate={setDate}
              when={`${day(data.at)}, ${time(data.at)} in New York`}
            />
          </Stack>
        </div>
      ) : (
        <Skeleton height={420} radius="xl" />
      )}
      <TypedCost />
    </Stack>
  );
}
