import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { problemSchema, quoteSchema } from "../lib/chart-data";
import { addQuote, STARTING } from "./use-live-prices";

const answerSchema = z.object({ quotes: z.array(quoteSchema) });
/** How long to wait between asking. */
const SOON = 3_000;
/** When nothing has changed for a while, such as at night, asking often is a waste. */
const LATER = 30_000;
const SETTLED = 5 * 60_000;
const NO_ANSWER = 12_000;

async function ask(): Promise<z.infer<typeof answerSchema>["quotes"]> {
  const answer = await fetch("/api/prices/quotes", { signal: AbortSignal.timeout(NO_ANSWER) });
  const content: unknown = await answer.json();
  if (!answer.ok) throw new Error(problemSchema.parse(content).problem);
  return answerSchema.parse(content).quotes;
}

/**
 * Asks for the latest prices every few seconds while `wanted`, and only while the page can be seen.
 * After two failures in a row every live price is dropped, so an old one is never left looking
 * current, and the owner decides when to start again.
 */
export function useAskedPrices(wanted: boolean) {
  const [live, setLive] = useState(STARTING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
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
        const quotes = await ask();
        if (over) return;
        failures = 0;
        if (JSON.stringify(quotes) !== last) {
          last = JSON.stringify(quotes);
          changedAt = Date.now();
        }
        setLive(({ prices }) => ({ status: "live", prices: quotes.reduce(addQuote, prices) }));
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
          Object.entries(prices).map(([symbol, { quote, trail }]) => [
            symbol,
            { quote: { ...quote, bid: null, ask: null }, trail: trail.map(settled) },
          ]),
        ),
      }));
      changedAt = Date.now();
      void next();
    };
    document.addEventListener("visibilitychange", seen);
    void next();
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [wanted, attempt]);

  const tryAgain = useCallback(() => {
    setLive(STARTING);
    setAttempt((count) => count + 1);
  }, []);
  return { live, tryAgain };
}

const settled = ({ at, price }: { at: number; price: number }) => ({ at, price });
