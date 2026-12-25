import { useCallback, useEffect, useState } from "react";
import {
  type Point,
  type PriceSymbol,
  problemSchema,
  type Quote,
  quoteSchema,
} from "../lib/chart-data";

/** The engine says something at least every 5 seconds, even when no price changes. */
const SILENCE = 16_000;
/** Prices can change dozens of times a second, which is more than anyone can read. */
const REDRAW = 100;

type Prices = Partial<Record<PriceSymbol, { quote: Quote; trail: Point[] }>>;

export interface LivePrices {
  status: "starting" | "live" | "off" | "stopped";
  /** Why there are no live prices. */
  problem?: string;
  prices: Prices;
}

export const STARTING: LivePrices = { status: "starting", prices: {} };

/** Adds a quote, keeping the last price of each minute for the chart. */
export function addQuote(prices: Prices, quote: Quote): Prices {
  const before = prices[quote.symbol]?.trail ?? [];
  if (quote.last === null || quote.lastAt === null) {
    return { ...prices, [quote.symbol]: { quote, trail: before } };
  }
  const at = Math.floor(quote.lastAt / 60) * 60;
  const kept = before[before.length - 1]?.at === at ? before.slice(0, -1) : before;
  const trail = [...kept, { at, price: quote.last, live: true }];
  return { ...prices, [quote.symbol]: { quote, trail } };
}

/**
 * Follows live prices while `wanted`. When they stop, every live price is dropped, so an old one is
 * never left looking current. It doesn't start again by itself, because that could take the prices
 * back from the owner's phone.
 */
export function useLivePrices(wanted: boolean) {
  const [live, setLive] = useState(STARTING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
    const stream = new EventSource("/api/prices/live");
    let silence: ReturnType<typeof setTimeout>;
    let redraw: ReturnType<typeof setTimeout> | undefined;
    let waiting: Quote[] = [];

    const end = (status: "off" | "stopped", problem: string) => {
      close();
      setLive({ status, problem, prices: {} });
    };
    const heard = () => {
      clearTimeout(silence);
      silence = setTimeout(() => end("stopped", "Live prices went quiet."), SILENCE);
    };
    const close = () => {
      stream.close();
      clearTimeout(silence);
      clearTimeout(redraw);
    };
    const reason = (event: MessageEvent<string>) =>
      problemSchema.parse(JSON.parse(event.data)).problem;

    heard();
    stream.addEventListener("quiet", heard);
    stream.addEventListener("quote", (event) => {
      heard();
      waiting.push(quoteSchema.parse(JSON.parse(event.data)));
      redraw ??= setTimeout(() => {
        const quotes = waiting;
        waiting = [];
        redraw = undefined;
        setLive(({ prices }) => ({ status: "live", prices: quotes.reduce(addQuote, prices) }));
      }, REDRAW);
    });
    stream.addEventListener("off", (event) => end("off", reason(event)));
    stream.addEventListener("stopped", (event) => end("stopped", reason(event)));
    stream.addEventListener("error", () => end("stopped", "The engine stopped answering."));
    return close;
  }, [wanted, attempt]);

  const tryAgain = useCallback(() => {
    setLive(STARTING);
    setAttempt((count) => count + 1);
  }, []);
  return { live, tryAgain };
}
