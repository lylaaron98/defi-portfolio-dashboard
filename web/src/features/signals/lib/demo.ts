"use client";

/*
 * SYNTHETIC: the demo's monitors, checked against the same made-up prices as the demo's chart. What
 * they "did" is worked out by the preview, so the demo shows exactly what the real checks would do.
 */
import { sampleCandles } from "@/features/prices/lib/sample-prices";
import { isSample } from "@/features/prices/lib/chart-data";
import { SIZES } from "@/features/prices/lib/candles";
import { kept } from "@/lib/kept";
import type { Board, Row } from "./board";
import { recent } from "./board";
import { basisOf, FIVE, preview } from "./check";
import { FOR_NOW, isMuted, type Monitor, sentence } from "./monitors";
import { apply, type Order, type Saved, type SavedEvent, savedSchema } from "./saved";
import type { State } from "./watch";

const made = (
  number: number,
  monitor: Omit<Monitor, "id" | "on" | "warn" | "hourly">,
): Monitor => ({
  id: `00000000-0000-4000-8000-00000000000${number}`,
  on: true,
  warn: monitor.rule.kind === "price",
  hourly: false,
  ...monitor,
});

const START: Saved = {
  monitors: [
    made(1, {
      symbol: "QQQ",
      rule: { kind: "move", way: "rises", percent: 0.25, minutes: 60 },
      mutedUntil: null,
    }),
    made(2, {
      symbol: "SPY",
      rule: { kind: "price", way: "above", price: 121 },
      mutedUntil: null,
    }),
    made(3, {
      symbol: "QQQ",
      rule: { kind: "strategy", strategy: "averages", side: "buy", size: "5m" },
      mutedUntil: null,
    }),
    made(4, {
      symbol: "SPY",
      rule: { kind: "level", way: "below", level: "vwap" },
      mutedUntil: null,
    }),
    made(5, {
      symbol: "SPY",
      rule: { kind: "level", way: "below", level: "previous-low" },
      mutedUntil: null,
    }),
    made(6, {
      symbol: "QQQ",
      rule: { kind: "move", way: "falls", percent: 0.5, minutes: 60 },
      mutedUntil: FOR_NOW,
    }),
  ],
  standings: {},
  events: [],
};

export const demoMonitors = kept("demo-monitors", savedSchema, START);

const madeUpBars = (monitor: Pick<Monitor, "symbol" | "rule">) =>
  isSample(monitor.symbol) ? sampleCandles(monitor.symbol, basisOf(monitor.rule) ?? "5").bars : [];

/** The made-up prices have ended, so their last candle has too. */
export const LATER = 86_400;

export const demoEnd = () => {
  const { bars } = sampleCandles("QQQ", "5");
  return bars[bars.length - 1][0] + FIVE;
};

function rowOf(monitor: Monitor, now: number): { row: Row; events: SavedEvent[] } {
  const bars = madeUpBars(monitor);
  const found = preview(monitor, bars, now + LATER);
  const text = sentence(monitor);
  const events = (found?.changes ?? [])
    .filter(({ said, at }) => said !== "alert" || found!.alerts.some((each) => each.at === at))
    .map(({ at, said }) => ({ id: monitor.id, at, said, text }));
  const alerts = found?.alerts ?? [];
  const alertedAt = alerts[alerts.length - 1]?.at ?? null;

  const state = (): State => {
    if (!monitor.on) return { show: "off" };
    if (isMuted(monitor, Date.now())) return { show: "muted" };
    if (!found) return { show: "blocked", why: "There aren’t enough past prices for this." };
    if (monitor.rule.kind === "strategy") {
      const lasts = SIZES[monitor.rule.size].minutes * 60;
      return { show: alertedAt !== null && now < alertedAt + lasts ? "alert" : "ok" };
    }
    return found.last
      ? { show: found.last.standing.phase, reading: found.last.reading }
      : { show: "waiting", why: "This level isn’t known yet." };
  };
  const points = bars.map(([at, , , , price]) => ({ at: at + FIVE, price }));
  return {
    row: { monitor, state: state(), alertedAt, count: alerts.length, points: recent(points) },
    events: monitor.on ? events : [],
  };
}

export function demoBoard(saved: Saved): Omit<Board, "change"> {
  const now = demoEnd();
  const all = saved.monitors.map((monitor) => rowOf(monitor, now));
  return {
    now,
    rows: all.map(({ row }) => row),
    events: all.flatMap(({ events }) => events).sort((one, other) => other.at - one.at),
  };
}

export async function changeDemo(order: Order): Promise<string | null> {
  const next = apply(demoMonitors.current(), order, Date.now() / 1000);
  if (typeof next === "string") return next;
  return demoMonitors.save(next)
    ? null
    : "Your browser didn’t save this, so it’s lost when you close the page.";
}
