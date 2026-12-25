/*
 * Official exchange rates. They're public, free and need no account, and nothing about the owner is
 * sent to get them. To use another source, read it into `Rates` in a file beside this one.
 */
import type { RatesAnswer } from "@/features/money/lib/currencies";
import { ratesAreOld } from "@/features/money/lib/total";
import { unstable_cache } from "next/cache";
import { ADDRESS, ratesFrom } from "./federal-reserve";

/** They change once a week. */
const HOURS_KEPT = 6;

// A failure isn't kept, so the last rates that worked go on being used, with their date
const latest = unstable_cache(
  async () => {
    const answer = await fetch(ADDRESS, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!answer.ok) throw new Error(`The exchange rate page answered ${answer.status}`);
    return ratesFrom(await answer.text());
  },
  ["exchange-rates"],
  { revalidate: HOURS_KEPT * 60 * 60 },
);

export async function exchangeRates(): Promise<RatesAnswer> {
  try {
    const rates = await latest();
    return { rates, old: ratesAreOld(rates, new Date().toISOString().slice(0, 10)) };
  } catch (error) {
    console.error("Exchange rates failed", error instanceof Error ? error.message : "");
    return { rates: null, problem: "The official exchange rates can’t be reached right now." };
  }
}
