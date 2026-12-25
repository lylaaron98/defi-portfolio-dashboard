import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { askSite } from "../lib/ask-site";
import { keep, useOwnList } from "../lib/own-list";
import { type Share, watchlistSchema } from "../lib/shares";

const namesSchema = z.object({ names: z.array(z.string()) });
const NONE: Share[] = [];
/** The list kept in this browser. No list at the source can have an empty name. */
export const OWN = "";

/** The lists kept at the source, and one kept here. `wanted` is false where there's no source to ask. */
export function useWatchlist(wanted: boolean) {
  const own = useOwnList();
  const [chosen, choose] = useState<string | null>(null);
  const settings = { enabled: wanted, retry: false, staleTime: 60_000 };
  const lists = useQuery({
    ...settings,
    queryKey: ["watchlists"],
    queryFn: ({ signal }) => askSite("/api/prices/watchlists", namesSchema, signal),
  });
  const names = lists.data?.names ?? [];
  // The source's own list of everything comes first
  const usual = names.find((each) => each === "All") ?? names[0] ?? OWN;
  const name = chosen ?? usual;
  const list = useQuery({
    ...settings,
    enabled: wanted && name !== OWN,
    queryKey: ["watchlists", name],
    queryFn: ({ signal }) =>
      askSite(`/api/prices/watchlists?${new URLSearchParams({ name })}`, watchlistSchema, signal),
  });

  return {
    name,
    names,
    choose,
    own,
    keep,
    shares: name === OWN ? own : (list.data?.shares ?? NONE),
    others: name === OWN ? 0 : (list.data?.others ?? 0),
    loading: wanted && (lists.isPending || (name !== OWN && list.isPending)),
    problem: (lists.error ?? (name === OWN ? null : list.error))?.message ?? null,
  };
}
export type FollowedList = ReturnType<typeof useWatchlist>;
