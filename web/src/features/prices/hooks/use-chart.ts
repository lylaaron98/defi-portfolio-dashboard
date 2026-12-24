import { useQuery } from "@tanstack/react-query";
import {
  type ChartData,
  chartSchema,
  type PriceSymbol,
  problemSchema,
  type Range,
} from "../lib/chart-data";

async function getChart(symbol: PriceSymbol, range: Range, signal: AbortSignal) {
  const answer = await fetch(`/api/prices?symbol=${symbol}&range=${range}`, { signal });
  const content: unknown = await answer.json();
  if (!answer.ok) throw new Error(problemSchema.parse(content).problem);
  return chartSchema.parse(content);
}

export function useChart(symbol: PriceSymbol, range: Range) {
  return useQuery<ChartData, Error>({
    queryKey: ["prices", symbol, range],
    queryFn: ({ signal }) => getChart(symbol, range, signal),
    // Stored prices only change once a day, but a new download should show without a reload.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    retry: false,
    // While another range loads, the last chart of the same share stays in place.
    placeholderData: (previous, query) => (query?.queryKey[1] === symbol ? previous : undefined),
  });
}
