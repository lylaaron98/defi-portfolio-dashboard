import type { Moment } from "./check";
import type { Monitor } from "./monitors";
import type { Order, SavedEvent } from "./saved";
import type { State } from "./watch";

export interface Row {
  monitor: Monitor;
  state: State;
  /** Its last alert, in seconds since 1970. */
  alertedAt: number | null;
  /** How many alerts there were in the days that are kept. */
  count: number;
  /** The last while of prices, for a small chart. */
  points: Moment[];
}

/** Everything the page shows, for the demo or for someone's own monitors. */
export interface Board {
  rows: Row[];
  /** Newest first. */
  events: SavedEvent[];
  /** In seconds since 1970. In the demo it's the end of the made-up prices. */
  now: number;
  /** Gives why it couldn't be done, or null once it is. */
  change: (order: Order) => Promise<string | null>;
}

const SHOWN = 90 * 60;
export const recent = (points: Moment[]) => {
  const last = points[points.length - 1]?.at ?? 0;
  return points.filter(({ at }) => at > last - SHOWN);
};

/** What needs looking at now, most pressing first. */
export const pressing = (rows: Row[]) => [
  ...rows.filter(({ state }) => state.show === "alert"),
  ...rows.filter(({ state }) => state.show === "warning"),
];
