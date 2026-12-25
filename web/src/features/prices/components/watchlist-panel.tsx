"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { dollars, signedPercent, toneOf } from "@/lib/format";
import { Select, Skeleton, Text } from "@mantine/core";
import type { LivePrices } from "../hooks/use-live-prices";
import { type FollowedList, OWN } from "../hooks/use-watchlist";
import type { Share } from "../lib/shares";

const OWN_VALUE = "own";
const FIRST = 25;
const money = (price: number | null | undefined) => (price ? dollars(price) : "–");

interface WatchlistPanelProps {
  watchlist: FollowedList;
  live: LivePrices;
  picked: string;
  onPick: (share: Share) => void;
}

/** Every share on a watchlist with its price now. Picking one opens its chart. */
export function WatchlistPanel({ watchlist, live, picked, onPick }: WatchlistPanelProps) {
  const { name, names, choose, shares, others, loading, problem } = watchlist;
  const quote = ({ symbol }: Share) => live.prices[symbol]?.quote;
  const change = (share: Share) => {
    const { last, before } = quote(share) ?? {};
    return last && before ? (last / before - 1) * 100 : null;
  };
  // A name can be anything, so the list kept here has a value none of them can have
  const values = [
    ...names.map((each) => ({ value: `list:${each}`, label: each })),
    { value: OWN_VALUE, label: "My list on this device" },
  ];

  return (
    <Panel
      note="Pick one to see its chart. The change is since the last 16:00 price from an earlier day."
      order={2}
      title="Watchlist"
      tools={
        <Select
          allowDeselect={false}
          aria-label="Which watchlist"
          data={values}
          onChange={(next) => next && choose(next === OWN_VALUE ? OWN : next.slice(5))}
          radius="xl"
          value={name === OWN ? OWN_VALUE : `list:${name}`}
          w={220}
        />
      }
    >
      {problem ? (
        <Text c="dimmed" role="alert" size="sm">
          {problem} You can still follow shares here: look one up above, then press “Add to my
          list”.
        </Text>
      ) : null}
      {loading ? (
        <Skeleton height={180} radius="lg" />
      ) : problem && name !== OWN ? null : (
        <DataTable<Share>
          across={4}
          columns={[
            { name: "Share", show: ({ symbol }) => symbol, sub: (share) => share.name },
            { name: "Price", number: true, show: (share) => money(quote(share)?.last) },
            {
              name: "Change",
              number: true,
              by: (share) => change(share) ?? -Infinity,
              show: (share) => {
                const now = change(share);
                return now === null ? "–" : signedPercent(now);
              },
              tone: (share) => toneOf(change(share) ?? 0),
            },
            { name: "Bid", number: true, show: (share) => money(quote(share)?.bid) },
            { name: "Ask", number: true, show: (share) => money(quote(share)?.ask) },
          ]}
          empty={
            name === OWN
              ? "Nothing here yet. Look up a share above, then press “Add to my list”."
              : "No US shares or funds on this list."
          }
          first={FIRST}
          id={({ symbol }) => symbol}
          key={name}
          label="Watchlist prices"
          onPick={onPick}
          picked={picked}
          rows={shares}
        />
      )}
      {others ? (
        <Text c="dimmed" size="xs">
          {others} more on this list can’t be shown here. Only US shares and funds are.
        </Text>
      ) : null}
    </Panel>
  );
}
