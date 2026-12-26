import { askSite } from "@/features/prices/lib/ask-site";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { CalendarEvent } from "./types";

const answerSchema = z.object({
  source: z.string(),
  // Only enough to tell what it is: this app's own server made it
  events: z.array(
    z.custom<CalendarEvent>(
      (event) =>
        z.object({ id: z.string(), title: z.string(), day: z.string() }).safeParse(event).success,
    ),
  ),
});
const NONE: CalendarEvent[] = [];

/** When the largest companies report in a month, from the source this admin connected. Nothing is stored. */
export function useEarnings(month: string, wanted: boolean) {
  const { data, error, isPending } = useQuery({
    enabled: wanted,
    queryKey: ["earnings", month],
    queryFn: ({ signal }) =>
      askSite(`/api/prices/earnings?${new URLSearchParams({ month })}`, answerSchema, signal),
    retry: false,
    // Companies announce their dates weeks ahead
    staleTime: 60 * 60_000,
  });
  return {
    events: data?.events ?? NONE,
    loading: wanted && isPending,
    problem: error?.message ?? null,
  };
}
