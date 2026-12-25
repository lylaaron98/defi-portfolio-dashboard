import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { askSite } from "../lib/ask-site";
import { keep, useOwnList } from "../lib/own-list";
import { type Share, watchlistSchema } from "../lib/shares";

const namesSchema = z.object({ names: z.array(z.string()) });
const NONE: Share[] = [];

/** The list kept in this browser, and the ones kept at the source. `wanted` is false where there's no source to ask. */
export function useWatchlist(wanted: boolean) {
  const own = useOwnList();
  const [lasts, setLasts] = useState(true);
  const [chosen, choose] = useState<string | null>(null);
  const settings = { enabled: wanted, retry: false, staleTime: 60_000 };
  const lists = useQuery({
    ...settings,
    queryKey: ["watchlists"],
    queryFn: ({ signal }) => askSite("/api/prices/watchlists", namesSchema, signal),
  });
  const names = lists.data?.names ?? [];
  // The source's own list of everything comes first
  const usual = names.find((each) => each === "All") ?? names[0] ?? null;
  const name = chosen ?? usual;
  const list = useQuery({
    ...settings,
    enabled: wanted && name !== null,
    queryKey: ["watchlists", name],
    queryFn: ({ signal }) =>
      askSite(
        `/api/prices/watchlists?${new URLSearchParams({ name: name ?? "" })}`,
        watchlistSchema,
        signal,
      ),
  });

  const shares = list.data?.shares ?? NONE;
  return {
    name,
    names,
    choose,
    own,
    keep: (share: Share, on: boolean) => setLasts(keep(share, on)),
    /** False when this browser won't keep the list after the page is closed. */
    lasts,
    shares,
    /** Both together, each share once. */
    all: [...new Map([...own, ...shares].map((share) => [share.symbol, share])).values()],
    others: list.data?.others ?? 0,
    loading: wanted && (lists.isPending || (name !== null && list.isPending)),
    problem: (lists.error ?? list.error)?.message ?? null,
  };
}
export type FollowedList = ReturnType<typeof useWatchlist>;
