import { z } from "zod";
import { problemSchema, type Quote, quoteSchema } from "./chart-data";
import { MOST_QUOTES } from "./shares";

/*
 * The top bar, the page and the monitors can all follow prices at once. This asks for everything they
 * want in one go and gives each its share, so having all three open asks no more often than one.
 */
const answerSchema = z.object({ quotes: z.array(quoteSchema) });
const NO_ANSWER = 12_000;
/** A little less than the time between asking, so nobody waits longer than they would alone. */
const FRESH = 2_500;

const wanted = new Set<{ symbols: string[] }>();
let latest: { symbols: Set<string>; at: number; quotes: Promise<Quote[]> } | null = null;

/** Says which prices someone is following, until the function it gives back is called. */
export function follow(symbols: string[]) {
  const mine = { symbols };
  wanted.add(mine);
  return () => {
    wanted.delete(mine);
    if (!wanted.size) latest = null;
  };
}

async function get(symbols: string[]): Promise<Quote[]> {
  const answer = await fetch(`/api/prices/quotes?symbols=${symbols.join(",")}`, {
    signal: AbortSignal.timeout(NO_ANSWER),
  });
  const content: unknown = await answer.json();
  if (!answer.ok) throw new Error(problemSchema.parse(content).problem);
  return answerSchema.parse(content).quotes;
}

/** The latest prices of `symbols`. */
export async function sharedQuotes(symbols: string[]): Promise<Quote[]> {
  const covered = latest && symbols.every((symbol) => latest!.symbols.has(symbol));
  if (!covered || Date.now() - latest!.at >= FRESH) {
    const all = [...new Set([...symbols, ...[...wanted].flatMap((each) => each.symbols)])];
    const asked = all.length > MOST_QUOTES ? symbols : all;
    const mine = { symbols: new Set(asked), at: Date.now(), quotes: get(asked) };
    latest = mine;
    // A failure is never handed on, so trying again really does
    mine.quotes.catch(() => {
      if (latest === mine) latest = null;
    });
  }
  const quotes = await latest!.quotes;
  return quotes.filter(({ symbol }) => symbols.includes(symbol));
}
