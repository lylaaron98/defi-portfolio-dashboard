/*
 * Reads prices from moomoo's online service. It only knows addresses that read, and nothing here is
 * stored. See https://open.moomoo.com/api/overview
 */
import {
  type Bar,
  type ChartData,
  newYorkDate,
  type PriceSymbol,
  type Quote,
  type Range,
  SYMBOLS,
  time,
} from "@/features/prices/lib/chart-data";
import { z } from "zod";
import { type Approval, BASE, fresh } from "./moomoo-sign-in";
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

// Checked first, because a refusal has no data. Some of moomoo's answers use the shorter names
const outcomeSchema = z.object({
  ret_code: z.number().optional(),
  code: z.number().optional(),
  skipped: z.array(z.object({ code: z.string() })).nullish(),
});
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
      }),
    ),
    next_time: z.number().nullish(),
  }),
  pagination: z.object({ has_more: z.boolean(), next_page_token: z.string().nullish() }).nullish(),
});
type Found = z.infer<typeof historySchema>["data"]["kline_list"][number];

const price = z.number().nullish();
const snapshotSchema = z.object({
  data: z.object({
    snapshot_list: z.array(
      z.object({
        code: z.string(),
        update_time: z.number(),
        last_price: price,
        bid_price: price,
        ask_price: price,
        pre_price: price,
        after_price: price,
        overnight_price: price,
      }),
    ),
  }),
});

const REASONS: Record<number, string> = {
  [-9]: "moomoo says your account can’t see these prices.",
  [-11]: "moomoo says that’s too many requests. Wait a minute.",
  [-12]: "Your moomoo account has used up its past prices for this week.",
};

export class Moomoo {
  constructor(
    private readonly userId: string,
    private approval: Approval,
  ) {}

  async chart(symbol: PriceSymbol, range: Range): Promise<ChartData> {
    const now = Date.now() / 1000;
    const { type, minutes, days, bars: wanted } = RANGE[range];
    const daily = minutes === null;
    const [found, latestDays] = await Promise.all([
      this.history(symbol, type, wanted, range === "1d" ? "day" : now - days * DAY, now),
      daily ? null : this.history(symbol, DAILY, 10, 0, now),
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

  async quotes(): Promise<Quote[]> {
    const content = await this.ask("/api/v1.0/quote/snapshot", {
      code_list: SYMBOLS.map((symbol) => `US.${symbol}`),
    });
    const { data } = readable(snapshotSchema, content);
    return SYMBOLS.map((symbol) => {
      const found = data.snapshot_list.find(({ code }) => code === `US.${symbol}`);
      if (!found) throw new PriceProblem(`moomoo has no live prices for ${symbol}.`);
      const updated = found.update_time / 1000;
      return {
        symbol,
        last: updated ? latest(found, time(updated)) : null,
        lastAt: updated || null,
        bid: found.bid_price || null,
        ask: found.ask_price || null,
      };
    });
  }

  /** Bars going back from now, oldest first, until `until` or the start of the last bar's day. */
  private async history(
    symbol: PriceSymbol,
    type: number,
    count: number,
    until: number | "day",
    now: number,
  ): Promise<Found[]> {
    const asked = {
      ktype: String(type),
      num: String(count),
      // As they were on the day, like the engine's own
      autype: "0",
      extended_time: until === "day" ? "1" : "0",
      end:
        type === DAILY ? newYorkDate(now) : new Date(now * 1000).toISOString().replace(/\.\d+/, ""),
    };
    let found: Found[] = [];
    let next: Record<string, string> = {};
    for (let page = 0; page < MOST_PAGES; page++) {
      const content = await this.ask(
        `/api/v1.0/quote/US.${symbol}/history-kline?${new URLSearchParams({ ...asked, ...next })}`,
      );
      const { data, pagination } = readable(historySchema, content);
      found = [...data.kline_list, ...found];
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

  private async ask(path: string, body?: object): Promise<unknown> {
    this.approval = await fresh(this.userId, this.approval);
    let answer = await this.send(path, body);
    if (answer.status === 401) {
      this.approval = await fresh(this.userId, this.approval, true);
      answer = await this.send(path, body);
    }
    if (answer.status === 401) {
      throw new PriceProblem("moomoo has ended your sign-in. Connect again on the Settings page.");
    }
    if (answer.status === 429) throw new PriceProblem(REASONS[-11]);
    if (!answer.ok) throw new PriceProblem(`moomoo answered with error ${answer.status}.`);
    const content: unknown = await answer.json().catch(() => null);
    const { ret_code, code, skipped } = readable(outcomeSchema, content);
    const result = ret_code ?? code;
    if (result !== 0) {
      throw new PriceProblem(REASONS[result ?? 0] ?? `moomoo refused, with code ${result}.`);
    }
    if (skipped?.length) throw new PriceProblem(REASONS[-9]);
    return content;
  }

  private async send(path: string, body?: object) {
    try {
      return await fetch(`${BASE}${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${this.approval.access}`,
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      throw new PriceProblem("Can’t reach moomoo. Try again in a minute.");
    }
  }
}

function readable<Kind>(schema: z.ZodType<Kind>, content: unknown): Kind {
  const found = schema.safeParse(content);
  if (!found.success) throw new PriceProblem("moomoo’s answer can’t be read.");
  return found.data;
}

/** The time on a bar. moomoo doesn't say if that's its start or its end, which is a minute apart. */
const at = (bar: Found) => bar.time_key / 1000;

/** 20260107 as 2026-01-07. */
const dashed = (date: number) => String(date).replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");

/** Late morning in New York, so that a day is drawn before its own live price. */
const lateMorning = (date: number) => Date.parse(`${dashed(date)}T15:00:00Z`) / 1000;

const endedDays = (bars: Found[], now: number) => {
  const today = newYorkDate(now);
  const closed = time(now) >= "16:00";
  return bars.filter(({ date }) => dashed(date) < today || (closed && dashed(date) === today));
};

/** moomoo keeps a price for each part of the day. The last update's own time says which is newest. */
function latest(
  found: z.infer<typeof snapshotSchema>["data"]["snapshot_list"][number],
  clock: string,
) {
  const early =
    clock < "04:00" || clock >= "20:00"
      ? found.overnight_price
      : clock < "09:30"
        ? found.pre_price
        : clock >= "16:00"
          ? found.after_price
          : null;
  return early || found.last_price || null;
}
