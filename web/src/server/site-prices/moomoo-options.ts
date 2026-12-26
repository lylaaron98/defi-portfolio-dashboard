/* Reads one expiry's calls and puts from moomoo, with their latest prices. */
import { RATE } from "@/features/options/lib/pricing";
import type { Contract, LiveChain } from "@/features/options/lib/types";
import { newYorkDate } from "@/features/prices/lib/chart-data";
import { z } from "zod";
import { type MoomooClient, readable } from "./moomoo-client";
import { quoteOf, type Snapshot, snapshots } from "./moomoo-snapshot";
import { PriceProblem } from "./price-problem";

/** Strikes nearest the share price. Some funds have hundreds. */
const STRIKES = 20;
const DENIED = "moomoo says your account can’t see option prices.";

const date = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const datesSchema = z.object({
  data: z.object({ expiration_list: z.array(z.object({ strike_time: date })) }),
});
const chainSchema = z.object({
  data: z.object({
    option_chain: z.array(
      z.object({
        code: z.string(),
        option_type: z.enum(["CALL", "PUT"]),
        strike_price: z.coerce.number().positive(),
        strike_time: date,
      }),
    ),
  }),
});
type Listed = z.infer<typeof chainSchema>["data"]["option_chain"][number];

export async function options(
  client: MoomooClient,
  symbol: string,
  asked?: string,
): Promise<LiveChain> {
  const about = `/api/v1.0/quote/US.${symbol}`;
  const [listed, found] = await Promise.all([
    // Adjusted contracts cover an odd number of shares, so only the usual 100 are asked for
    client.ask(`${about}/option-expiration?filter_standard=STANDARD`),
    snapshots(client, [`US.${symbol}`]),
  ]);
  const { last, lastAt } = quoteOf(symbol, found.get(`US.${symbol}`));
  if (!last || !lastAt) throw new PriceProblem(`moomoo has no live price for ${symbol}.`);

  const today = newYorkDate(Date.now() / 1000);
  const dates = readable(datesSchema, listed).data.expiration_list.map((each) => each.strike_time);
  const expiries = [...new Set(dates)]
    .filter((each) => each >= today)
    .sort()
    .map((each) => ({ date: each, days: (Date.parse(each) - Date.parse(today)) / 86_400_000 }));
  if (!expiries.length) throw new PriceProblem(`moomoo lists no options on ${symbol}.`);
  const chosen =
    expiries.find((each) => each.date === asked) ??
    expiries.find(({ days }) => days > 0) ??
    expiries[0];

  const range = new URLSearchParams({
    start: chosen.date,
    end: chosen.date,
    filter_standard: "STANDARD",
  });
  const chain = readable(chainSchema, await client.ask(`${about}/option-chain?${range}`));
  const contracts = nearest(
    chain.data.option_chain.filter((each) => each.strike_time === chosen.date),
    last,
  );
  if (!contracts.length) throw new PriceProblem(`moomoo lists no ${symbol} options for that date.`);
  const prices = await snapshots(
    client,
    contracts.map(({ code }) => code),
    DENIED,
  );
  return {
    source: "moomoo",
    symbol,
    share: last,
    at: lastAt,
    rate: RATE,
    expiries,
    expiry: {
      ...chosen,
      contracts: contracts.map((each) => contractOf(each, prices.get(each.code))),
    },
  };
}

function nearest(all: Listed[], share: number) {
  const strikes = [...new Set(all.map((each) => each.strike_price))]
    .sort((a, b) => Math.abs(a - share) - Math.abs(b - share))
    .slice(0, STRIKES);
  return all
    .filter((each) => strikes.includes(each.strike_price))
    .sort((a, b) => a.strike_price - b.strike_price);
}

const contractOf = (listed: Listed, found: Snapshot | undefined): Contract => ({
  id: listed.code,
  kind: listed.option_type === "CALL" ? "call" : "put",
  strike: listed.strike_price,
  ...patchOf(found),
});

/** The parts of a contract that change. */
export const patchOf = (found: Snapshot | undefined) => ({
  bid: found?.bid_price || null,
  ask: found?.ask_price || null,
  volatility: found?.option_implied_volatility ? found.option_implied_volatility / 100 : null,
  volume: found?.volume ?? null,
  open: found?.option_open_interest ?? null,
});
