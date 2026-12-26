import { useCallback, useEffect, useState } from "react";
import { follow, sharedQuotes } from "../lib/shared-quotes";
import { STARTING, withQuotes } from "./use-live-prices";

/** How long to wait between asking. */
const SOON = 3_000;
/** When nothing has changed for a while, such as at night, asking often is a waste. */
const LATER = 30_000;
const SETTLED = 5 * 60_000;

/**
 * Asks for the latest prices of `symbols`, written with commas between, every few seconds while `wanted`, and only while the page can be seen.
 * After two failures in a row every live price is dropped, so an old one is never left looking
 * current, and the owner decides when to start again.
 */
export function useAskedPrices(wanted: boolean, symbols: string) {
  const [live, setLive] = useState(STARTING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
    const asked = symbols.split(",");
    const leave = follow(asked);
    let over = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let last = "";
    let changedAt = Date.now();

    const next = async () => {
      if (over || asking || document.hidden) return;
      asking = true;
      clearTimeout(timer);
      try {
        const quotes = await sharedQuotes(asked);
        if (over) return;
        failures = 0;
        if (JSON.stringify(quotes) !== last) {
          last = JSON.stringify(quotes);
          changedAt = Date.now();
        }
        setLive(({ prices }) => withQuotes(prices, quotes));
      } catch (error) {
        if (over) return;
        if (++failures > 1) {
          // Errors from the browser itself don't say anything useful
          const known = error instanceof Error && error.constructor === Error;
          const problem = known ? error.message : "The site stopped answering.";
          setLive({ status: "stopped", problem, prices: {} });
          over = true;
          return;
        }
      } finally {
        asking = false;
      }
      timer = setTimeout(next, Date.now() - changedAt > SETTLED ? LATER : SOON);
    };

    const seen = () => {
      if (document.hidden) {
        clearTimeout(timer);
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
      void next();
    };
    document.addEventListener("visibilitychange", seen);
    void next();
    return () => {
      over = true;
      leave();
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
