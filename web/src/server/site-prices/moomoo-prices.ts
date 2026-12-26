/*
 * Reads prices from moomoo's online service. It only knows addresses that read, and nothing here is
 * stored. See https://open.moomoo.com/api/overview
 */
import { type Base, MINUTES, newYorkClock, type Stretch } from "@/features/prices/lib/candles";
import {
  type Bar,
  type ChartData,
  newYorkDate,
  type Quote,
  type Range,
  time,
} from "@/features/prices/lib/chart-data";
import { z } from "zod";
import type { News, SitePrices } from ".";
import { type MoomooClient, readable } from "./moomoo-client";
import { earnings } from "./moomoo-earnings";
import { search, watchlist, watchlists } from "./moomoo-lists";
import { options, patchOf } from "./moomoo-options";
import { pushed } from "./moomoo-push";
import { codeOf, quoteOf, snapshots } from "./moomoo-snapshot";
import { PriceProblem } from "./price-problem";

const PAGE = 370;
const MOST_PAGES = 4;

/** moomoo's numbers for how long a bar is, how far back each range goes, and how many bars that takes. */
const RANGE: Record<Range, { type: number; minutes: number | null; days: number; bars: number }> = {
  "1d": { type: 1, minutes: 1, days: 1, bars: PAGE },
  "1w": { type: 6, minutes: 5, days: 7, bars: PAGE },
  "1m": { type: 8, minutes: 30, days: 31, bars: PAGE },
  "6m": { type: 2, minutes: null, days: 183, bars: 140 },
  "1y": { type: 2, minutes: null, days: 366, bars: 270 },
  "2y": { type: 2, minutes: null, days: 731, bars: PAGE },
};
const DAILY = 2;
const DAY = 86_400;

/** The same for one stretch of candles. "day" is back to the start of the last bar's day. */
const STRETCH: Record<Base, { type: number; days: number | "day"; early: boolean }> = {
  1: { type: 1, days: "day", early: true },
  5: { type: 6, days: 8, early: true },
  30: { type: 8, days: 35, early: false },
  day: { type: DAILY, days: 731, early: false },
};

const historySchema = z.object({
  data: z.object({
    kline_list: z.array(
      z.object({
        time_key: z.number(),
        date: z.number(),
        open: z.number(),
        high: z.number(),
        low: z.number(),
        close: z.number(),
        volume: z.number().nullish(),
      }),
    ),
    /** Volumes are this many powers of ten too large. */
    volume_precision: z.number().nullish(),
    next_time: z.number().nullish(),
  }),
  pagination: z.object({ has_more: z.boolean(), next_page_token: z.string().nullish() }).nullish(),
});
type Found = z.infer<typeof historySchema>["data"]["kline_list"][number];

interface Going {
  /** How many bars to ask for at a time. */
  count: number;
  until: number | "day";
  end: number;
  early?: boolean;
}

export class Moomoo implements SitePrices {
  constructor(private readonly client: MoomooClient) {}

  async chart(symbol: string, range: Range): Promise<ChartData> {
    const now = Date.now() / 1000;
    const { type, minutes, days, bars: wanted } = RANGE[range];
    const daily = minutes === null;
    const [found, latestDays] = await Promise.all([
      this.history(symbol, type, {
        count: wanted,
        until: range === "1d" ? "day" : now - days * DAY,
        end: now,
        early: range === "1d",
      }),
      daily ? null : this.history(symbol, DAILY, { count: 10, until: 0, end: now }),
    ]);
    // A day or a minute that hasn't ended is left out, because the live price stands for it
    const ended = daily ? endedDays(found, now) : found.filter((bar) => at(bar) <= now - 60);
    if (!ended.length) throw new PriceProblem(`moomoo has no ${symbol} prices to show.`);
    const last = ended[ended.length - 1];
    const shown =
      range === "1d"
        ? ended.filter((bar) => bar.date === last.date)
        : ended.filter((bar) => at(bar) > at(last) - days * DAY);
    return {
      source: "moomoo",
      asked: true,
      minutes,
      bars: shown.map((bar): Bar => {
        const starts = daily ? lateMorning(bar.date) : at(bar);
        return [starts, bar.open, bar.high, bar.low, bar.close];
      }),
      closes: endedDays(latestDays ?? found, now)
        .slice(-2)
        .reverse()
        .map(({ date, close }) => ({ day: dashed(date), price: close })),
    };
  }

  /** Bars that have ended, going back from `before`, or from now. */
  async candles(symbol: string, size: Base, before?: number): Promise<Stretch> {
    const now = Date.now() / 1000;
    const { type, days, early } = STRETCH[size];
    const minutes = MINUTES[size];
    const daily = minutes === null;
    const end = before ?? now;
    const found = await this.history(symbol, type, {
      count: PAGE,
      until: days === "day" ? days : end - days * DAY,
      end,
      early,
    });
    const length = (minutes ?? 0) * 60;
    const late = !daily && namedByEnd(found, early) ? length : 0;
    const bars = (daily ? endedDays(found, now) : found)
      .map((bar): Bar => {
        const starts = daily ? lateMorning(bar.date) : at(bar) - late;
        return [starts, bar.open, bar.high, bar.low, bar.close, bar.volume ?? null];
      })
      .filter(([starts]) => starts < end && (daily || starts + length <= now));
    // Going back ends with an empty answer. With nothing at all, there's no chart to show
    if (!bars.length && before === undefined) {
      throw new PriceProblem(`moomoo has no ${symbol} prices to show.`);
    }
    return { source: "moomoo", asked: true, minutes, bars, more: bars.length > 0 };
  }

  /** One for each share asked for. moomoo leaves out any it has no price for, so those are empty. */
  async quotes(symbols: string[]): Promise<Quote[]> {
    const found = await snapshots(this.client, symbols.map(codeOf));
    if (!found.size) throw new PriceProblem("moomoo has no live prices for these shares.");
    return symbols.map((symbol) => quoteOf(symbol, found.get(codeOf(symbol))));
  }

  /** The first answer has a quote for every share, like `quotes`. Later ones have what changed. */
  async *follow(symbols: string[], contracts: string[], signal: AbortSignal): AsyncGenerator<News> {
    const symbolOf = new Map(symbols.map((symbol) => [codeOf(symbol), symbol]));
    let first = true;
    const wanted = { prices: [...symbolOf.keys()], books: contracts };
    for await (const found of pushed(this.client, wanted, signal)) {
      if (first && !found.size) throw new PriceProblem("moomoo has no live prices for these.");
      const codes = first ? wanted.prices : [...found.keys()].filter((code) => symbolOf.has(code));
      yield {
        quotes: codes.map((code) => quoteOf(symbolOf.get(code)!, found.get(code))),
        contracts: contracts.flatMap((id) => {
          const latest = found.get(id);
          return latest ? { id, ...patchOf(latest) } : [];
        }),
      };
      first = false;
    }
  }

  watchlists = () => watchlists(this.client);
  watchlist = (name: string) => watchlist(this.client, name);
  search = (text: string) => search(this.client, text);
  options = (symbol: string, date?: string) => options(this.client, symbol, date);
  earnings = (month: string) => earnings(this.client, month);

  /**
   * Bars going back from `end`, oldest first, until `until` or the start of the last bar's day. `early`
   * adds trading before and after the main session.
   */
  private async history(
    symbol: string,
    type: number,
    { count, until, end, early }: Going,
  ): Promise<Found[]> {
    const asked = {
      ktype: String(type),
      num: String(count),
      // As they were on the day, like the engine's own
      autype: "0",
      extended_time: early ? "1" : "0",
      end:
        type === DAILY ? newYorkDate(end) : new Date(end * 1000).toISOString().replace(/\.\d+/, ""),
    };
    let found: Found[] = [];
    let next: Record<string, string> = {};
    for (let page = 0; page < MOST_PAGES; page++) {
      const content = await this.client.ask(
        `/api/v1.0/quote/US.${symbol}/history-kline?${new URLSearchParams({ ...asked, ...next })}`,
      );
      const { data, pagination } = readable(historySchema, content);
      const scale = 10 ** (data.volume_precision ?? 0);
      const list = data.kline_list.map((bar) => ({
        ...bar,
        volume: typeof bar.volume === "number" ? bar.volume / scale : null,
      }));
      found = [...list, ...found];
      const enough =
        until === "day"
          ? found[0]?.date !== found[found.length - 1]?.date
          : until === 0 || (found.length > 0 && at(found[0]) < until);
      if (enough || !pagination?.has_more || !data.kline_list.length) break;
      if (pagination.next_page_token) next = { page_token: pagination.next_page_token };
      else if (data.next_time) next = { next_time: String(data.next_time) };
      else break;
    }
    return found;
  }
}

/** The time on a bar. moomoo doesn't say if that's its start or its end, which is a minute apart. */
const at = (bar: Found) => bar.time_key / 1000;

/**
 * True when bars are named after the minute they end. Nothing starts at the close, so a bar with that
 * time gives it away.
 */
const namedByEnd = (bars: Found[], early: boolean) => {
  const closes = (early ? 20 : 16) * 3600;
  return bars.some((bar) => newYorkClock(at(bar)) % DAY === closes);
};

/** 20260107 as 2026-01-07. */
const dashed = (date: number) => String(date).replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");

/** Late morning in New York, so that a day is drawn before its own live price. */
const lateMorning = (date: number) => Date.parse(`${dashed(date)}T15:00:00Z`) / 1000;

const endedDays = (bars: Found[], now: number) => {
  const today = newYorkDate(now);
  const closed = time(now) >= "16:00";
  return bars.filter(({ date }) => dashed(date) < today || (closed && dashed(date) === today));
};
