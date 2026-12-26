import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type Base, type Stretch, stretchSchema, withNewest } from "../lib/candles";
import { problemSchema } from "../lib/chart-data";

export async function getStretch(
  symbol: string,
  base: Base,
  before: number | null,
  signal: AbortSignal,
) {
  const until = before === null ? "" : `&before=${before}`;
  const answer = await fetch(`/api/prices/candles?symbol=${symbol}&size=${base}${until}`, {
    signal,
  });
  const content: unknown = await answer.json();
  if (!answer.ok) throw new Error(problemSchema.parse(content).problem);
  return stretchSchema.parse(content);
}

type Stretches = InfiniteData<Stretch, number | null>;

/**
 * A share's candles, starting with the latest stretch and going back when asked. Every `every`
 * milliseconds the latest are read again, and what was loaded before them stays.
 */
export function useCandles(symbol: string, base: Base, every: number) {
  const client = useQueryClient();
  const queryKey = ["candles", symbol, base];
  const found = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => getStretch(symbol, base, pageParam, signal),
    initialPageParam: null as number | null,
    getNextPageParam: ({ more, bars }) => (more && bars.length ? bars[0][0] : undefined),
    // Reading every stretch again would ask for far more than the new ones
    staleTime: Infinity,
    retry: false,
    // While another length loads, the last chart of the same share stays in place
    placeholderData: (previous, query) => (query?.queryKey[1] === symbol ? previous : undefined),
  });

  useQuery({
    queryKey: ["newest-candles", symbol, base],
    queryFn: async ({ signal }) => {
      const newest = await getStretch(symbol, base, null, signal);
      client.setQueryData<Stretches>(queryKey, (all) => {
        if (!all) return all;
        const pages = withNewest(all.pages, newest);
        return { pages, pageParams: all.pageParams.slice(0, pages.length) };
      });
      return Date.now();
    },
    enabled: found.isSuccess && !found.isPlaceholderData,
    // The first stretch has only just been read
    initialData: () => client.getQueryState(queryKey)?.dataUpdatedAt || Date.now(),
    initialDataUpdatedAt: () => client.getQueryState(queryKey)?.dataUpdatedAt || Date.now(),
    staleTime: every,
    refetchInterval: every,
    retry: false,
  });
  return found;
}
