/*
 * Follows moomoo's prices as they change. moomoo pushes what it can, and everything is asked for again
 * every few seconds, which gives bids and asks, fills in what isn't pushed and catches anything missed.
 * Nothing here is stored. See https://open.moomoo.com/api/quote/push/overview
 */
import { z } from "zod";
import type { MoomooClient } from "./moomoo-client";
import { figure, type Snapshot, snapshots } from "./moomoo-snapshot";

const ADDRESS = "wss://webapi-quote.moomoo.com/ws";
/** Everything is asked for again this often. moomoo allows 100 requests a minute. */
const EVERY = 3_000;
/** Prices can change dozens of times a second, which is more than anyone can read. */
const TOGETHER = 100;
/** After a lost connection. The prices above carry on meanwhile. */
const AGAIN = 5_000;
/**
 * The smallest account may have 100 of these at a time. A refusal covers a whole request, so they're
 * asked for a few at a time and the ones before it stay.
 */
const MOST_PUSHED = 100;
const AT_ONCE = 20;
/** moomoo can't push these, or the account can't see them. */
const NOT_THESE = [-8, -9];

const part = z.object({ data_time_ms: figure, price: figure }).nullish();
const level = z.array(z.object({ price: figure })).nullish();
const messageSchema = z.object({
  session_id: z.unknown().optional(),
  ret_code: z.number().optional(),
  code: z.number().optional(),
  type: z.string().optional(),
  symbol: z.string().optional(),
  data: z.unknown().optional(),
});
const priceSchema = z.object({
  data_time_ms: figure,
  last_price: figure,
  prev_close_price: figure,
  pre_market: part,
  after_market: part,
  overnight: part,
});
const bookSchema = z.object({ bid_list: level, ask_list: level });

/** The parts of a snapshot that belong to its own time, so an older one never replaces them. */
const TIMED = [
  "update_time",
  "last_price",
  "prev_close_price",
  "pre_price",
  "after_price",
  "overnight_price",
] as const;

/** By moomoo's code. One it no longer has a price for is there without one. */
type Known = Map<string, Snapshot | undefined>;

/** What one pushed message changes, or null when it's about something else. */
function changeIn(type: string | undefined, data: unknown): Partial<Snapshot> | null {
  if (type === "QUOTE") {
    const { data: found } = priceSchema.safeParse(data);
    if (!found) return null;
    const { pre_market, after_market, overnight } = found;
    const times = [found, pre_market, after_market, overnight];
    const change: Partial<Snapshot> = {
      update_time: Math.max(...times.map((each) => each?.data_time_ms ?? 0)),
      last_price: found.last_price,
      prev_close_price: found.prev_close_price,
      pre_price: pre_market?.price,
      after_price: after_market?.price,
      overnight_price: overnight?.price,
    };
    // A part that's left out says nothing about the price already known
    return Object.fromEntries(Object.entries(change).filter(([, value]) => value != null));
  }
  if (type === "ORDER_BOOK") {
    const { data: found } = bookSchema.safeParse(data);
    if (!found) return null;
    // Nobody offering is news too
    return {
      bid_price: found.bid_list?.[0]?.price ?? null,
      ask_price: found.ask_list?.[0]?.price ?? null,
    };
  }
  return null;
}

const older = (one: Partial<Snapshot>, other: Snapshot | undefined) =>
  (one.update_time ?? 0) < (other?.update_time ?? 0);

/** What to follow. A share's price is pushed, and for an option it's the bid and ask that matter. */
export interface Followed {
  prices: string[];
  books: string[];
}

/** Gives the latest of each code that changed, at once and then until `signal` ends it. */
export async function* pushed(
  client: MoomooClient,
  { prices, books }: Followed,
  signal: AbortSignal,
): AsyncGenerator<Known> {
  const all = [...prices, ...books];
  const known: Known = new Map();
  const changed = new Set<string>();
  /** When each code's bid and ask were last pushed, in milliseconds since 1970. */
  const bookedAt = new Map<string, number>();
  let wake = () => {};
  let failures = 0;
  let failure: unknown;

  const change = (code: string, next: Snapshot | undefined) => {
    if (JSON.stringify(known.get(code)) === JSON.stringify(next)) return;
    known.set(code, next);
    changed.add(code);
    wake();
  };

  const look = async () => {
    const asked = Date.now();
    const found = await snapshots(client, all);
    for (const code of all) {
      const before = known.get(code);
      const latest = found.get(code);
      if (!latest) {
        change(code, undefined);
        continue;
      }
      const next = { ...before, ...latest };
      next.prev_close_price ??= before?.prev_close_price;
      if (before && older(latest, before)) {
        for (const name of TIMED) next[name] = before[name];
      }
      // Pushed while this was on its way
      if (before && (bookedAt.get(code) ?? 0) >= asked) {
        next.bid_price = before.bid_price;
        next.ask_price = before.ask_price;
      }
      change(code, next);
    }
  };

  const hear = (code: string, type: string | undefined, data: unknown) => {
    const found = changeIn(type, data);
    const before = known.get(code);
    // Without a first look there's nothing to add it to
    if (!found || !before || (type === "QUOTE" && older(found, before))) return;
    if (type === "ORDER_BOOK") bookedAt.set(code, Date.now());
    change(code, { ...before, ...found });
  };

  await look();
  // Even with no price for any of them, the first answer says so
  yield new Map(known);
  changed.clear();
  if (signal.aborted) return;

  const connection = connect(client, { prices, books }, hear);
  let timer: ReturnType<typeof setTimeout>;
  const lookAgain = async () => {
    try {
      await look();
      failures = 0;
    } catch (error) {
      // One failure can pass by itself. After a second, nothing old is left looking current
      if (++failures > 1) {
        failure = error;
        wake();
        return;
      }
    }
    if (!signal.aborted) timer = setTimeout(lookAgain, EVERY);
  };
  timer = setTimeout(lookAgain, EVERY);
  const end = () => wake();
  signal.addEventListener("abort", end);
  try {
    while (true) {
      if (!changed.size && !failure && !signal.aborted) {
        await new Promise<void>((done) => (wake = done));
      }
      if (signal.aborted) return;
      if (failure) throw failure;
      const news: Known = new Map([...changed].map((code) => [code, known.get(code)]));
      changed.clear();
      yield news;
      await new Promise((done) => setTimeout(done, TOGETHER));
    }
  } finally {
    signal.removeEventListener("abort", end);
    clearTimeout(timer);
    connection.close();
  }
}

/** Only ever signs in, and asks for prices. A failure is noted, because the prices still arrive the other way. */
function connect(
  client: MoomooClient,
  { prices, books }: Followed,
  hear: (code: string, type: string | undefined, data: unknown) => void,
) {
  const requests = requestsFor(prices, books);
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let over = false;

  const close = () => {
    over = true;
    clearTimeout(timer);
    socket?.close();
  };
  const refused = (reason: string) => {
    console.warn(`moomoo push: ${reason}`);
    close();
  };
  const again = () => {
    if (!over) timer = setTimeout(open, AGAIN);
  };

  async function open() {
    let access: string;
    try {
      access = await client.access();
    } catch {
      return again();
    }
    if (over) return;
    const waiting = [...requests];
    const mine = (socket = new WebSocket(ADDRESS));
    const send = (message: object) => mine.send(JSON.stringify(message));
    const askNext = () => {
      const next = waiting.shift();
      if (next) send({ action: "subscribe", ...next });
    };
    mine.addEventListener("open", () =>
      send({
        action: "auth",
        data: { auth_type: "oauth2", authorization: `Bearer ${access}` },
      }),
    );
    mine.addEventListener("message", ({ data }) => {
      const message = messageSchema.safeParse(read(data)).data;
      if (!message || over) return;
      const { ret_code, code } = message;
      if (message.symbol) hear(message.symbol, message.type, message.data);
      else if (message.session_id !== undefined) askNext();
      else if (ret_code !== undefined) {
        if (ret_code !== 0) console.warn(`moomoo push: code ${ret_code}`);
        // Some may be refused on their own. After any other refusal, the ones already taken stay
        if (ret_code === 0 || NOT_THESE.includes(ret_code)) askNext();
      } else if (code) refused(`code ${code}`);
    });
    // An error is always followed by this
    mine.addEventListener("close", () => {
      if (socket === mine) again();
    });
  }
  void open();
  return { close };
}

function requestsFor(prices: string[], books: string[]) {
  const requests: ({ order_book: string[] } | { quote: string[] })[] = [];
  const split = (codes: string[], ask: (some: string[]) => (typeof requests)[number]) => {
    for (let from = 0; from < codes.length; from += AT_ONCE) {
      requests.push(ask(codes.slice(from, from + AT_ONCE)));
    }
  };
  // Someone looking at options has few of them, so the shares get what's left
  const first = books.slice(0, MOST_PUSHED);
  split(first, (order_book) => ({ order_book }));
  split(prices.slice(0, MOST_PUSHED - first.length), (quote) => ({ quote }));
  return requests;
}

function read(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}
