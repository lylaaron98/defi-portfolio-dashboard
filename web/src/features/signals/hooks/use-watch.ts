import { useAskedPrices } from "@/features/prices/hooks/use-asked-prices";
import { getStretch } from "@/features/prices/hooks/use-candles";
import type { Base } from "@/features/prices/lib/candles";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { basisOf, type Said, type Standing } from "../lib/check";
import { sentence } from "../lib/monitors";
import { lastAlert, type Order, type Report, type Saved } from "../lib/saved";
import { type Feed, type History, judge, type Judged, untilNextCandle } from "../lib/watch";

/** How long prices can be missing before that's worth writing down. */
const MISSING = 2 * 60;
const AGAIN = 30_000;

export interface Notice {
  id: string;
  said: Exclude<Said, "ok">;
  text: string;
  /** In seconds since 1970. */
  at: number;
}

/** What this device has seen, which can be ahead of what's saved. */
interface Seen {
  /** What it watched for then. A monitor that was changed since starts afresh. */
  text: string;
  standing: Standing;
  alertedAt: number | null;
}

const asHistory = (found: UseQueryResult<History>[]) =>
  found.map(
    ({ data, error }): History | undefined =>
      data ?? (error ? { bars: [], readAt: 0, problem: error.message } : undefined),
  );

const newer = (one: Standing | undefined, other: Standing | undefined) =>
  !one || (other && other.at > one.at) ? (other ?? null) : one;

/**
 * Checks every monitor each time prices arrive. It works while the page can be seen, because that's
 * when prices are asked for.
 */
export function useWatch(
  saved: Saved | undefined,
  change: (order: Order) => Promise<string | null>,
  onNotice: (notices: Notice[]) => void,
) {
  const monitors = useMemo(() => (saved?.monitors ?? []).filter(({ on }) => on), [saved]);
  const symbols = useMemo(
    () => [...new Set(monitors.map(({ symbol }) => symbol))].sort(),
    [monitors],
  );
  const wanted = symbols.length > 0;
  const { live, tryAgain } = useAskedPrices(wanted, symbols.join(","));
  const moving = live.moving === true;

  // A price alone doesn't need these, but the small chart beside it does
  const asked = useMemo(() => {
    const all = monitors.map(({ symbol, rule }) => `${symbol} ${basisOf(rule) ?? "5"}`);
    return [...new Set(all)].sort().map((each) => each.split(" ") as [string, Base]);
  }, [monitors]);
  const histories = useQueries({
    queries: asked.map(([symbol, base]) => ({
      queryKey: ["monitor-candles", symbol, base],
      queryFn: async ({ signal }: { signal: AbortSignal }) => ({
        bars: (await getStretch(symbol, base, null, signal)).bars,
        readAt: Date.now() / 1000,
      }),
      // Nothing new can be read while nothing trades
      refetchInterval: moving ? () => untilNextCandle(base, Date.now()) : (false as const),
      staleTime: 4 * 60_000,
      retry: 1,
    })),
    combine: asHistory,
  });

  // It carries on by itself after a break, unlike a page someone is looking at
  const stopped = live.status === "stopped";
  useEffect(() => {
    if (!stopped) return;
    const timer = setTimeout(tryAgain, AGAIN);
    return () => clearTimeout(timer);
  }, [stopped, tryAgain]);

  const [judged, setJudged] = useState<Record<string, Judged["state"]>>({});
  const [now, setNow] = useState(0);
  const [lost, setLost] = useState<string | null>(null);
  const waiting = useRef<Extract<Order, { do: "report" }>>({ do: "report", changes: [] });
  const sending = useRef(false);
  const missing = useRef<{ since: number; why: string; told: boolean } | null>(null);
  const retryAt = useRef(0);
  const seen = useRef<Record<string, Seen>>({});

  const feed = useMemo((): Omit<Feed, "now" | "problem"> => {
    const past = new Map(asked.map((each, index) => [each.join(" "), histories[index]]));
    return {
      quote: (symbol) => live.prices[symbol]?.quote,
      trail: (symbol) => live.prices[symbol]?.trail ?? [],
      history: (symbol, base) => past.get(`${symbol} ${base}`),
    };
  }, [asked, histories, live.prices]);

  useEffect(() => {
    if (!saved) return;
    const at = Date.now() / 1000;
    if (live.status === "stopped") {
      missing.current ??= { since: at, why: "", told: false };
      missing.current.why = live.problem ?? "Prices stopped arriving.";
    }
    const out = missing.current;
    let prices: typeof waiting.current.prices;
    if (out && live.status === "live") {
      if (out.told) prices = { said: "back", at };
      missing.current = null;
    } else if (out && !out.told && at - out.since > MISSING) {
      out.told = true;
      prices = { said: "blocked", at: out.since };
    }

    const states: typeof judged = {};
    const nextSeen: typeof seen.current = {};
    const changes: Report[] = [];
    const notices: Notice[] = [];
    for (const monitor of saved.monitors) {
      const text = sentence(monitor);
      const own = seen.current[monitor.id];
      const mine = own?.text === text && monitor.on ? own : undefined;
      const before = newer(mine?.standing, saved.standings[monitor.id]);
      const alertedAt = Math.max(mine?.alertedAt ?? 0, lastAlert(saved, monitor.id) ?? 0) || null;
      const { state, standing, said } = judge(monitor, before, alertedAt, {
        ...feed,
        now: at,
        problem: missing.current?.why,
      });
      states[monitor.id] = state;
      if (standing) {
        changes.push({ id: monitor.id, ...standing, said });
        nextSeen[monitor.id] = {
          text,
          standing,
          alertedAt: said === "alert" ? standing.at : alertedAt,
        };
      } else if (mine) nextSeen[monitor.id] = mine;
      if (said === "alert" || said === "warning") {
        notices.push({ id: monitor.id, said, text, at });
      }
    }
    seen.current = nextSeen;
    /* eslint-disable react-hooks/set-state-in-effect -- prices arrive from outside React */
    setJudged(states);
    setNow(at);
    /* eslint-enable react-hooks/set-state-in-effect */
    if (notices.length) onNotice(notices);
    const ahead = waiting.current;
    waiting.current = {
      do: "report",
      changes: [...ahead.changes, ...changes].slice(-50),
      prices: prices ?? ahead.prices,
    };
    void send();

    async function send() {
      const { changes: some, prices: about } = waiting.current;
      if (sending.current || Date.now() < retryAt.current || (!some.length && !about)) return;
      sending.current = true;
      const order = waiting.current;
      waiting.current = { do: "report", changes: [] };
      const problem = await change(order);
      // Kept for next time, in front of anything newer
      if (problem) {
        retryAt.current = Date.now() + AGAIN;
        waiting.current = {
          do: "report",
          changes: [...order.changes, ...waiting.current.changes].slice(-50),
          prices: waiting.current.prices ?? order.prices,
        };
      }
      setLost(problem);
      sending.current = false;
    }
  }, [saved, live, feed, change, onNotice]);

  return { states: judged, now, feed, moving, status: live.status, problem: live.problem, lost };
}
