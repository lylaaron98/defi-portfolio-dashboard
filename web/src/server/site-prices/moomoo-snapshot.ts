/* moomoo's latest prices, for shares and for options. */
import { type Quote, time } from "@/features/prices/lib/chart-data";
import { isCoin } from "@/features/prices/lib/coins";
import { z } from "zod";
import { type MoomooClient, readable } from "./moomoo-client";

/** moomoo writes some numbers as text, and leaves some out. */
export const figure = z.preprocess(
  (value) => (typeof value === "string" ? (value.trim() ? Number(value) : null) : value),
  z.number().nullish(),
);
const snapshotSchema = z.object({
  data: z.object({
    snapshot_list: z.array(
      z.object({
        code: z.string(),
        update_time: figure,
        last_price: figure,
        prev_close_price: figure,
        bid_price: figure,
        ask_price: figure,
        pre_price: figure,
        after_price: figure,
        overnight_price: figure,
        volume: figure,
        option_open_interest: figure,
        /** 25.5 means 25.5%. */
        option_implied_volatility: figure,
      }),
    ),
  }),
});
export type Snapshot = z.infer<typeof snapshotSchema>["data"]["snapshot_list"][number];

/** By moomoo's code. It takes up to 400 codes, and leaves out what it has no price for. */
export async function snapshots(client: MoomooClient, codes: string[], denied?: string) {
  const content = await client.ask("/api/v1.0/quote/snapshot", {
    body: { code_list: codes },
    denied,
  });
  const { data } = readable(snapshotSchema, content);
  return new Map(data.snapshot_list.map((each) => [each.code, withoutCoinClose(each)]));
}

/**
 * For a coin, this can be minutes behind what moomoo pushes, with another day's close. Only the pushed one is
 * used, or the change since then would jump between the two.
 */
const withoutCoinClose = (each: Snapshot): Snapshot =>
  each.code.startsWith("CC.") ? { ...each, prev_close_price: null } : each;

/** moomoo's name for a US share, a fund or a coin priced in US dollars. */
export const codeOf = (symbol: string) =>
  isCoin(symbol) ? `CC.${symbol.replace("-", "")}` : `US.${symbol}`;

export function quoteOf(symbol: string, found: Snapshot | undefined): Quote {
  const lastAt = found?.update_time ? found.update_time / 1000 : null;
  if (!found || !lastAt) {
    return { symbol, last: null, lastAt: null, bid: null, ask: null, before: null };
  }
  const book = { bid: found.bid_price || null, ask: found.ask_price || null };
  // Coins trade all day, so there are no parts of the day to choose between
  if (isCoin(symbol)) {
    const last = found.last_price || null;
    return { symbol, last, lastAt, ...book, before: found.prev_close_price || null };
  }
  const clock = time(lastAt);
  // From 20:00 it's the next day's trading, and the main session's last price is the one before it
  const nextDay = clock < "09:30" || clock >= "20:00";
  return {
    symbol,
    last: latest(found, clock),
    lastAt,
    ...book,
    before: (nextDay ? found.last_price : found.prev_close_price) || null,
  };
}

/** moomoo keeps a price for each part of the day. The last update's own time says which is newest. */
function latest(found: Snapshot, clock: string) {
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
