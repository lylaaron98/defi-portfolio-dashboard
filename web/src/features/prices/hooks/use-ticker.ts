import { useCallback, useEffect, useMemo, useState } from "react";
import { askSite } from "../lib/ask-site";
import { type ChartData, chartSchema, day, SYMBOLS } from "../lib/chart-data";
import { useOwnList } from "../lib/own-list";
import { askedTicks, chartTicks, stopped, symbolsFor } from "../lib/ticker";
import { useAskedPrices } from "./use-asked-prices";
import { useLivePrices } from "./use-live-prices";

/** Stored or made-up prices for the two funds, where nothing can be asked for. */
function useCharts(wanted: boolean) {
  const [charts, setCharts] = useState<ChartData[]>();
  const [problem, setProblem] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    const asking = new AbortController();
    Promise.all(
      SYMBOLS.map((symbol) =>
        askSite(`/api/prices?symbol=${symbol}&range=1d`, chartSchema, asking.signal),
      ),
    ).then(setCharts, (error: unknown) => {
      if (asking.signal.aborted) return;
      const known = error instanceof Error && error.constructor === Error;
      setProblem(known ? error.message : "Prices can’t be read right now.");
    });
    return () => asking.abort();
  }, [wanted, attempt]);
  const tryAgain = useCallback(() => {
    setProblem(undefined);
    setAttempt((count) => count + 1);
  }, []);
  return { charts, problem, tryAgain };
}

/** `connected` means this visitor's own source can be asked for prices. */
export function useTicker(connected: boolean) {
  const still = stopped.use();
  const own = useOwnList();
  const symbols = useMemo(() => symbolsFor(own), [own]);
  const stored = useCharts(!connected);
  // A source connected since the page opened answers for the charts too
  const asks = connected || stored.charts?.[0].asked === true;
  const source = stored.charts?.[0].source;
  const madeUp = !asks && stored.charts !== undefined && (source === null || source === "sample");
  const asked = useAskedPrices(asks && !still, symbols.join(","));
  const sent = useLivePrices(!asks && !still && stored.charts !== undefined && !madeUp);
  const { live, tryAgain } = asks ? asked : sent;

  const ticks = asks
    ? askedTicks(symbols, live)
    : stored.charts
      ? chartTicks(stored.charts, live)
      : [];
  const problem = asks ? live.problem : stored.problem;

  const label = () => {
    if (madeUp) return "Sample";
    if (still) return "Stopped";
    if (live.status === "live") return live.moving ? "Live" : "Latest";
    if (asks || !stored.charts) return "Latest";
    const { bars } = stored.charts[0];
    return day(bars[bars.length - 1][0]);
  };

  return {
    ticks,
    /** Why there's nothing to show. */
    problem: ticks.length ? undefined : problem,
    tryAgain: asks ? tryAgain : stored.tryAgain,
    label: label(),
    moving: !still && !madeUp && live.status === "live" && live.moving === true,
    still,
    setStill: (next: boolean) => {
      // Prices from before it was stopped could be old by now
      if (!next) tryAgain();
      stopped.save(next);
    },
  };
}
