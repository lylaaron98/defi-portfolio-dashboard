import type { PageData, Sourced } from "..";
import { sampleFutures } from "./futures";
import { sampleHoldings } from "./holdings";
import { sampleLoans, samplePools, sampleVaults } from "./defi";
import { sampleOptions } from "./options";
import { samplePriceData } from "./price-data";
import { sampleSession } from "./session";
import { sampleRuns } from "./test-runs";

const madeUp = async <Data>(data: Data): Promise<Sourced<Data>> => ({ source: null, data });

/** The ones left out have their own way to choose between samples and the real thing. */
export const samplePageData: Omit<PageData, "news" | "results" | "realPools"> = {
  testRuns: () => madeUp(sampleRuns()),
  session: (symbol, day) => madeUp(sampleSession(symbol, day)),
  priceData: () => madeUp(samplePriceData()),
  options: () => madeUp(sampleOptions()),
  futures: () => madeUp(sampleFutures()),
  holdings: (shares) =>
    madeUp(
      shares ? sampleHoldings(shares, new Date().toISOString().slice(0, 10)) : sampleHoldings(),
    ),
  loans: () => madeUp(sampleLoans()),
  vaults: () => madeUp(sampleVaults()),
  pools: () => madeUp(samplePools()),
};
