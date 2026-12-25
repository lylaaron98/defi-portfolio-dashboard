import { problemSchema } from "@/features/prices/lib/chart-data";
import { useQuery } from "@tanstack/react-query";
import { type Exchanges, exchangesSchema } from "./exchanges";

export function useExchanges() {
  return useQuery<Exchanges, Error>({
    queryKey: ["exchanges"],
    queryFn: async ({ signal }) => {
      const answer = await fetch("/api/exchanges", { signal });
      const content: unknown = await answer.json();
      if (!answer.ok) throw new Error(problemSchema.parse(content).problem);
      return exchangesSchema.parse(content);
    },
    // Each look uses the owner's key, so it only looks when the page opens or is asked
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}
