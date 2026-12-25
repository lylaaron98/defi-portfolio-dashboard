"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { dollars, signedPercent, toneOf } from "@/lib/format";
import { Select, Skeleton, Text } from "@mantine/core";
import type { LivePrices } from "../hooks/use-live-prices";
import type { FollowedList } from "../hooks/use-watchlist";
import type { Share } from "../lib/shares";

const FIRST = 25;
const money = (price: number | null | undefined) => (price ? dollars(price) : "–");

interface ShareTableProps {
  label: string;
  empty: string;
  shares: Share[];
  live: LivePrices;
  picked: string;
  onPick: (share: Share) => void;
}

/** Shares with their prices now. */
function ShareTable({ label, empty, shares, live, picked, onPick }: ShareTableProps) {
  const quote = ({ symbol }: Share) => live.prices[symbol]?.quote;
  const change = (share: Share) => {
    const { last, before } = quote(share) ?? {};
    return last && before ? (last / before - 1) * 100 : null;
  };
  return (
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
      empty={empty}
      first={FIRST}
      id={({ symbol }) => symbol}
      label={label}
      onPick={onPick}
      picked={picked}
      rows={shares}
    />
  );
}

interface WatchlistPanelsProps extends Pick<ShareTableProps, "live" | "picked" | "onPick"> {
  watchlist: FollowedList;
  /** Where the other lists are kept, as the page names it. */
  source: string;
}

/**
 * The list kept here, then the ones at the source. They're apart, so a share added here is never hidden
 * behind another list. Picking one opens its chart.
 */
export function WatchlistPanels({ watchlist, source, ...table }: WatchlistPanelsProps) {
  const { name, names, choose, own, shares, lasts, others, loading, problem } = watchlist;
  return (
    <>
      <Panel
        note="Shares you added here, saved in this browser only. Pick one to see its chart. The change is since the last 16:00 price from an earlier day."
        title="My list"
      >
        <ShareTable
          {...table}
          empty="Nothing here yet. Look up a share on the Chart tab, then press “Add to my list”."
          label="My list"
          shares={own}
        />
        {lasts ? null : (
          <Text role="alert" size="sm">
            This browser won’t save your list, so it’s lost when you close the page. Private
            browsing or blocked site data can cause this.
          </Text>
        )}
      </Panel>

      {loading || problem || name !== null ? (
        <Panel
          note={`Read from your ${source} account. To change these, use ${source}’s own app.`}
          order={2}
          title={`${source} lists`}
          tools={
            name === null ? null : (
              <Select
                allowDeselect={false}
                aria-label={`Which ${source} list`}
                data={names}
                onChange={(next) => next && choose(next)}
                radius="xl"
                value={name}
                w={220}
              />
            )
          }
        >
          {problem ? (
            <Text c="dimmed" role="alert" size="sm">
              {problem}
            </Text>
          ) : loading ? (
            <Skeleton height={180} radius="lg" />
          ) : (
            <ShareTable
              {...table}
              empty="No US shares or funds on this list."
              key={name}
              label={`${source} list`}
              shares={shares}
            />
          )}
          {others ? (
            <Text c="dimmed" size="xs">
              {others} more on this list can’t be shown here. Only US shares and funds are.
            </Text>
          ) : null}
        </Panel>
      ) : null}
    </>
  );
}
