/*
 * Real prices on the live site, for one signed-in admin at a time. Each admin reads prices with their
 * own permission, so nobody sees another's. Everything here has to agree before one is fetched, and
 * anything missing means sample prices. Another source can take over by returning it from here.
 */
import type { LiveChain } from "@/features/options/lib/types";
import type { CalendarEvent } from "@/features/news/lib/types";
import type { News } from "@/features/prices/lib/price-news";
import type { Base, Stretch } from "@/features/prices/lib/candles";
import type { ChartData, Quote, Range } from "@/features/prices/lib/chart-data";
import type { Share, Watchlist } from "@/features/prices/lib/shares";
import { reaches } from "@/features/accounts/lib/access";
import { visitor } from "@/server/accounts";
import { MoomooClient } from "./moomoo-client";
import { Moomoo } from "./moomoo-prices";
import { approvalOf, COPIED, finish, start } from "./moomoo-sign-in";
import { forget } from "./store";

export type { News };

export interface SitePrices {
  chart(symbol: string, range: Range): Promise<ChartData>;
  /** The latest stretch of candles that starts before a time. */
  candles(symbol: string, size: Base, before?: number): Promise<Stretch>;
  quotes(symbols: string[]): Promise<Quote[]>;
  /** The latest of these shares and option contracts, then each change as it happens, until `signal` ends it. */
  follow(symbols: string[], contracts: string[], signal: AbortSignal): AsyncGenerator<News>;
  /** The names of the lists kept at the source. */
  watchlists(): Promise<string[]>;
  watchlist(name: string): Promise<Watchlist>;
  search(text: string): Promise<Share[]>;
  /** One expiry's calls and puts. Without a date, it's the next one after today. */
  options(symbol: string, date?: string): Promise<LiveChain>;
  /** When the largest companies report in a month, or null for one that can't be asked about. */
  earnings(month: string): Promise<CalendarEvent[] | null>;
}

export interface PriceConnection {
  source: string;
  /** When it was approved, in milliseconds since 1970, or null when it isn't. */
  since: number | null;
}

type Asked = { headers: Pick<Headers, "get"> };

/** The live site's own address, or null anywhere else, such as a preview or a computer. */
function siteAddress(request: Asked): string | null {
  const { VERCEL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL: name } = process.env;
  if (!VERCEL || VERCEL_ENV !== "production" || !name) return null;
  return request.headers.get("host") === name ? `https://${name}` : null;
}

/** The admin who's asking, or null. Without sign-in there's no admin, so there are no real prices. */
async function owner(request: Asked) {
  const site = siteAddress(request);
  if (!site) return null;
  const { account } = await visitor();
  return account && reaches(account, "owner") ? { id: account.id, site } : null;
}

/** Null means samples. */
export async function sitePrices(request: Asked): Promise<SitePrices | null> {
  const asking = await owner(request);
  const approval = asking && (await approvalOf(asking.id));
  return approval ? new Moomoo(new MoomooClient(asking.id, approval)) : null;
}

/** Null when this visitor can't connect a source here. */
export async function priceConnection(request: Asked): Promise<PriceConnection | null> {
  const asking = await owner(request);
  if (!asking) return null;
  return { source: "moomoo", since: (await approvalOf(asking.id))?.since ?? null };
}

export type Way = "return" | "copy";

const back = (site: string, way: Way) =>
  way === "copy" ? COPIED : `${site}/api/price-sign-in/callback`;

/** Each of these gives null when this visitor can't connect a source here. */
export async function startSignIn(request: Asked, way: Way): Promise<string | null> {
  const asking = await owner(request);
  return asking && start(asking.id, back(asking.site, way));
}

export async function finishSignIn(request: Asked, answer: URLSearchParams, way: Way) {
  const asking = await owner(request);
  if (!asking) return null;
  await finish(asking.id, answer, back(asking.site, way));
  return true;
}

export async function disconnect(request: Asked) {
  const asking = await owner(request);
  if (!asking) return null;
  await forget(asking.id);
  return true;
}
