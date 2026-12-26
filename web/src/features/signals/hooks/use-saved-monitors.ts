import { problemSchema } from "@/features/prices/lib/chart-data";
import { askSite } from "@/features/prices/lib/ask-site";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { type Order, type Saved, savedSchema } from "../lib/saved";

const KEY = ["monitors"];
const NOT_SAVED = "That wasn’t saved. Check your connection and try again.";

/** Someone's own monitors, from the site. They're read again on coming back, in case another device changed them. */
export function useSavedMonitors() {
  const client = useQueryClient();
  const found = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => askSite("/api/monitors", savedSchema, signal),
    refetchOnWindowFocus: "always",
    retry: 1,
  });

  /** Gives why it couldn't be done, or null once it's saved. */
  const change = useCallback(
    async (order: Order): Promise<string | null> => {
      try {
        // An older answer still on its way would undo this on the page
        await client.cancelQueries({ queryKey: KEY });
        const answer = await fetch("/api/monitors", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(order),
        });
        const content: unknown = await answer.json();
        if (!answer.ok) return problemSchema.parse(content).problem;
        client.setQueryData<Saved>(KEY, savedSchema.parse(content));
        return null;
      } catch {
        return NOT_SAVED;
      }
    },
    [client],
  );
  const { refetch } = found;
  const startAgain = useCallback(async () => {
    const answer = await fetch("/api/monitors", { method: "DELETE" }).catch(() => null);
    // Without this it still says why they can't be opened
    if (answer?.ok) await refetch();
  }, [refetch]);
  return {
    startAgain,
    saved: found.data,
    problem: found.error?.message,
    again: refetch,
    change,
  };
}
