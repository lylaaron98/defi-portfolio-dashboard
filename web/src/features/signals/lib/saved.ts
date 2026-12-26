/*
 * Everything saved about someone's monitors, and the changes that can be made to it. The live site
 * does this on the server and keeps it encrypted. The demo does the same in the browser.
 */
import { z } from "zod";
import { dayOf, PHASES } from "./check";
import { monitorSchema, MOST_MONITORS, sentence } from "./monitors";

const DAY = 86_400;
/** How long what happened is kept, and how much of it. */
export const KEPT_DAYS = 30;
const MOST_EVENTS = 500;

const standingSchema = z.object({ phase: z.enum(PHASES), at: z.number() });
const eventSchema = z.object({
  /** The monitor, or null for prices as a whole. */
  id: z.uuid().nullable(),
  /** In seconds since 1970. */
  at: z.number(),
  said: z.enum(["alert", "warning", "ok", "blocked", "back"]),
  /** What it watched for then. The price that did it is never kept. */
  text: z.string().max(200),
});
export type SavedEvent = z.infer<typeof eventSchema>;

export const savedSchema = z.object({
  monitors: z.array(monitorSchema).max(MOST_MONITORS),
  standings: z.record(z.string(), standingSchema),
  /** Newest first. */
  events: z.array(eventSchema),
});
export type Saved = z.infer<typeof savedSchema>;
export const NOTHING: Saved = { monitors: [], standings: {}, events: [] };

const changeSchema = standingSchema.extend({
  id: z.uuid(),
  said: z.enum(["alert", "warning", "ok"]).nullable(),
});
export type Report = z.infer<typeof changeSchema>;

export const orderSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("save"), monitor: monitorSchema }),
  z.object({ do: z.literal("remove"), id: z.uuid() }),
  z.object({
    do: z.literal("mute"),
    ids: z.array(z.uuid()).max(MOST_MONITORS),
    until: z.number().int().positive().nullable(),
  }),
  z.object({
    do: z.literal("report"),
    changes: z.array(changeSchema).max(MOST_MONITORS),
    /** Prices stopping or coming back, for every monitor at once. */
    prices: z.object({ said: z.enum(["blocked", "back"]), at: z.number() }).optional(),
  }),
]);
export type Order = z.infer<typeof orderSchema>;

/** The page offers to start again when it's told this. */
export const UNREADABLE = "Your saved monitors can’t be opened.";
export const FULL = `You can have up to ${MOST_MONITORS} monitors. Remove one first.`;

const without = <T>(all: Record<string, T>, id: string) =>
  Object.fromEntries(Object.entries(all).filter(([key]) => key !== id));

/** What's saved after a change, or a reason it can't be made. `now` is in seconds since 1970. */
export function apply(saved: Saved, order: Order, now: number): Saved | string {
  const { monitors, standings } = saved;
  switch (order.do) {
    case "save": {
      const { monitor } = order;
      const before = monitors.find(({ id }) => id === monitor.id);
      if (!before && monitors.length >= MOST_MONITORS) return FULL;
      // One that watches for something else, or was off, starts afresh
      const same = before && before.on && sentence(before) === sentence(monitor);
      return {
        ...saved,
        monitors: before
          ? monitors.map((each) => (each.id === monitor.id ? monitor : each))
          : [...monitors, monitor],
        standings: same ? standings : without(standings, monitor.id),
      };
    }
    case "remove":
      return {
        ...saved,
        monitors: monitors.filter(({ id }) => id !== order.id),
        standings: without(standings, order.id),
      };
    case "mute":
      return {
        ...saved,
        monitors: monitors.map((each) =>
          order.ids.includes(each.id) ? { ...each, mutedUntil: order.until } : each,
        ),
      };
    case "report":
      return reported(saved, order, now);
  }
}

/** Two devices can see the same thing at once, so only the first to say so counts. */
function reported(
  saved: Saved,
  { changes, prices }: Extract<Order, { do: "report" }>,
  now: number,
): Saved {
  const standings = { ...saved.standings };
  const found: SavedEvent[] = [];
  const sensible = (at: number) => at > now - DAY && at < now + 300;
  for (const { id, phase, at, said } of changes) {
    const monitor = saved.monitors.find((each) => each.id === id);
    if (!monitor || !sensible(at)) continue;
    const before = standings[id];
    if (before && at <= before.at) continue;
    const again =
      before?.phase === phase && monitor.rule.kind !== "strategy" && dayOf(before.at) === dayOf(at);
    if (again) continue;
    standings[id] = { phase, at };
    if (said) found.push({ id, at, said, text: sentence(monitor) });
  }
  const lastPrices = saved.events.find(({ id }) => id === null);
  if (prices && sensible(prices.at) && (lastPrices?.said ?? "back") !== prices.said) {
    found.push({ id: null, ...prices, text: "Every monitor" });
  }
  const events = [...found, ...saved.events]
    .filter(({ at }) => at > now - KEPT_DAYS * DAY)
    .sort((one, other) => other.at - one.at)
    .slice(0, MOST_EVENTS);
  return { ...saved, standings, events };
}

export const lastAlert = ({ events }: Saved, monitor: string) =>
  events.find(({ id, said }) => id === monitor && said === "alert")?.at ?? null;
