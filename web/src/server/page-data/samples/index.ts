import type { PageData, Sourced } from "..";
import { sampleFutures } from "./futures";
import { sampleHoldings } from "./holdings";
import { sampleLoans, samplePools, sampleVaults } from "./defi";
import { sampleNews } from "./news";
import { sampleOptions } from "./options";
import { samplePriceData } from "./price-data";
import { sampleSession } from "./session";
import { sampleRuns } from "./test-runs";

const madeUp = async <Data>(data: Data): Promise<Sourced<Data>> => ({ source: null, data });

export const samplePageData: PageData = {
  testRuns: () => madeUp(sampleRuns()),
  session: (symbol, day) => madeUp(sampleSession(symbol, day)),
  priceData: () => madeUp(samplePriceData()),
  options: () => madeUp(sampleOptions()),
  futures: () => madeUp(sampleFutures()),
  news: () => madeUp(sampleNews()),
  holdings: () => madeUp(sampleHoldings()),
  loans: () => madeUp(sampleLoans()),
  vaults: () => madeUp(sampleVaults()),
  pools: () => madeUp(samplePools()),
};
