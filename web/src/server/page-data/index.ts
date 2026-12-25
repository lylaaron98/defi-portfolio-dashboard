/*
 * Where every page except Wallet and Markets gets its figures. A page only knows this interface, so
 * a real source can take over one page at a time without the page changing.
 *
 * Money, holdings and tests are samples in the demo account only: the real one shows the person's own or
 * says there are none. See `docs/demo-account.md`.
 *
 * News, price data, test results and pool prices are real on the owner's computer, and news on the live
 * site too. The rest are samples so far. Apart from official news, a real source is for the owner's
 * computer alone: it has to ask `realPricesAllowed` in `real-prices.ts` first, name itself in `source`,
 * and show a failure as one.
 * Samples never stand in for real figures.
 */
import type { FuturesMarket } from "@/features/futures/lib/types";
import type { News } from "@/features/news/lib/types";
import type { OptionChain } from "@/features/options/lib/types";
import type { Holdings } from "@/features/portfolio/lib/holdings";
import type { SharePrices } from "@/features/portfolio/lib/share-prices";
import type { Pool } from "@/features/pools/lib/pools";
import type { RealPools } from "@/features/pools/lib/real-pools";
import type { PriceDataReport } from "@/features/price-data/lib/stored";
import type { PriceSymbol } from "@/features/prices/lib/chart-data";
import type { Session } from "@/features/replay/lib/types";
import type { SavedResults } from "@/features/testing/lib/saved-results";
import type { RuleTest } from "@/features/testing/lib/types";
import type { Loan } from "@/features/loans/lib/loans";
import type { Vault } from "@/features/vaults/lib/vaults";
import { news } from "./news";
import { realPools } from "./pools";
import { priceData } from "./price-data";
import { results } from "./results";
import { samplePageData } from "./samples";

export interface Sourced<Data> {
  /** Where it came from, or null when it's made up. */
  source: string | null;
  data: Data;
}

export interface PageData {
  testRuns(): Promise<Sourced<RuleTest[]>>;
  /** Saved test results with one of them open, or null where only samples may show. */
  results(asked?: number): Promise<SavedResults | null>;
  /** One day to replay. A day it doesn't have gives the latest one. */
  session(symbol: PriceSymbol, day?: string): Promise<Sourced<Session>>;
  priceData(): Promise<Sourced<PriceDataReport>>;
  options(): Promise<Sourced<OptionChain[]>>;
  futures(): Promise<Sourced<FuturesMarket[]>>;
  news(): Promise<Sourced<News>>;
  /** What the demo account starts with. Its shares are at genuine prices when some are given. */
  holdings(shares?: SharePrices | null): Promise<Sourced<Holdings>>;
  loans(): Promise<Sourced<Loan[]>>;
  vaults(): Promise<Sourced<Vault[]>>;
  pools(): Promise<Sourced<Pool[]>>;
  /** Real pools' prices and trading, or null where only samples may show. */
  realPools(): Promise<RealPools | null>;
}

export const pageData = (): PageData => ({
  ...samplePageData,
  news,
  priceData,
  results,
  realPools,
});
