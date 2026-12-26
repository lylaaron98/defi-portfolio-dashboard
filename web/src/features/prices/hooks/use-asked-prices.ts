import { useCallback, useEffect, useState } from "react";
import type { Quote } from "../lib/chart-data";
import { canStream, join } from "../lib/price-stream";
import { follow, sharedQuotes } from "../lib/shared-quotes";
import { STARTING, withQuotes } from "./use-live-prices";

/** How long to wait between asking, when prices can't be sent as they change. */
const SOON = 3_000;
/** When nothing has changed for a while, such as at night, asking often is a waste. */
const LATER = 30_000;
const SETTLED = 5 * 60_000;

/**
 * The latest prices of `symbols`, written with commas between, while `wanted` and only while the page can be
 * seen. They're sent as they change where that works, and otherwise asked for every few seconds.
 * After two failures in a row every live price is dropped, so an old one is never left looking
 * current, and the owner decides when to start again.
 */
export function useAskedPrices(wanted: boolean, symbols: string) {
  const [live, setLive] = useState(STARTING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
    const asked = symbols.split(",");
    const stopSharing = follow(asked);
    let leave: (() => void) | undefined;
    let over = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let last = "";
    let changedAt = Date.now();

    const stop = (problem: string) => {
      setLive({ status: "stopped", problem, prices: {} });
      over = true;
    };
    const show = (quotes: Quote[]) => setLive(({ prices }) => withQuotes(prices, quotes));

    const start = () => {
      if (leave) return;
      if (!canStream()) return void next();
      leave = join({
        symbols: asked,
        onNews: ({ quotes }) => show(quotes),
        onEnd: (why) => {
          leave = undefined;
          if (over) return;
          if (typeof why === "object") return stop(why.problem);
          changedAt = why === "quiet" ? 0 : Date.now();
          last = "";
          void next();
        },
      });
    };

    const next = async () => {
      if (over || asking || leave || document.hidden) return;
      asking = true;
      clearTimeout(timer);
      try {
        const quotes = await sharedQuotes(asked);
        if (over || leave) return;
        failures = 0;
        const latest = JSON.stringify(quotes);
        const changed = latest !== last && last !== "";
        if (changed) changedAt = Date.now();
        last = latest;
        show(quotes);
        if (changed && canStream() && !document.hidden) return start();
      } catch (error) {
        if (over || leave) return;
        if (++failures > 1) {
          // Errors from the browser itself don't say anything useful
          const known = error instanceof Error && error.constructor === Error;
          return stop(known ? error.message : "The site stopped answering.");
        }
      } finally {
        asking = false;
      }
      timer = setTimeout(next, Date.now() - changedAt > SETTLED ? LATER : SOON);
    };

    const seen = () => {
      if (document.hidden) {
        clearTimeout(timer);
        leave?.();
        leave = undefined;
        return;
      }
      if (over) return;
      // The last prices could be hours old by now
      setLive(({ prices }) => ({
        status: "starting",
        prices: Object.fromEntries(
          Object.entries(prices).flatMap(([symbol, each]) =>
            each
              ? [[symbol, { quote: { ...each.quote, ...OLD }, trail: each.trail.map(settled) }]]
              : [],
          ),
        ),
      }));
      changedAt = Date.now();
      start();
    };
    document.addEventListener("visibilitychange", seen);
    if (!document.hidden) start();
    return () => {
      over = true;
      leave?.();
      stopSharing();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [wanted, symbols, attempt]);

  const tryAgain = useCallback(() => {
    setLive(STARTING);
    setAttempt((count) => count + 1);
  }, []);
  return { live, tryAgain };
}

/** Taken off a quote that may be hours old, so it isn't shown as the price now. */
const OLD = { last: null, lastAt: null, bid: null, ask: null };
const settled = ({ at, price }: { at: number; price: number }) => ({ at, price });
