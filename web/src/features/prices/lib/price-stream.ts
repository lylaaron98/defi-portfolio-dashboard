import { type ContractPrice } from "@/features/options/lib/types";
import { problemSchema, type Quote } from "./chart-data";
import { newest, type News, newsSchema } from "./price-news";
import { MOST_CONTRACTS, MOST_FOLLOWED } from "./shares";

/*
 * One connection that sends prices as they change, shared by the top bar, the page and the monitors.
 * Vercel ends a connection after 5 minutes, so the next one opens before that and takes over once it has
 * prices. An open connection uses up the site's free hours, so it's only held while the page is in use and
 * something is changing. Whoever follows prices asks for them every few seconds instead when it ends.
 */

/** The site says something at least every 5 seconds, even when no price changes. */
const SILENCE = 16_000;
/** When nothing has changed for this long, such as at night, there's nothing to send. */
const SETTLED = 5 * 60_000;
/** Without a touch, a key or a scroll for this long, nobody may be looking. */
const AWAY = 30 * 60_000;
/** How long to go without one after it's lost. */
const REST = 60_000;
/** Lets everything on a page ask before one connection opens for all of it. */
const GATHER = 50;

export interface Follower {
  symbols: string[];
  contracts?: string[];
  /** Called with what changed, and at least every few seconds with nothing when nothing did. */
  onNews: (news: News) => void;
  onEnd: (why: Ending) => void;
}

/** "quiet" when there was nothing to send or nobody there, and `problem` when the source refused. */
export type Ending = "quiet" | "lost" | { problem: string };

const followers = new Set<Follower>();
/** The latest of everything on the connection, for whoever joins it later. */
let quotes = new Map<string, Quote>();
let contracts = new Map<string, ContractPrice>();
let current: Connection | null = null;
let next: Connection | null = null;
let gathering: ReturnType<typeof setTimeout> | undefined;
let restUntil = 0;
let changedAt = 0;
let usedAt = 0;

interface Connection {
  asked: { symbols: Set<string>; contracts: Set<string> };
  close: () => void;
}

const USES = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchmove",
  "scroll",
  // Back from another tab or a locked phone
  "visibilitychange",
];
const used = () => {
  usedAt = Date.now();
};
let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  used();
  for (const name of USES) window.addEventListener(name, used, { capture: true, passive: true });
}

/** False when prices have to be asked for instead. */
export function canStream() {
  if (typeof EventSource === "undefined") return false;
  listen();
  return Date.now() >= restUntil && Date.now() - usedAt < AWAY;
}

const mine = ({ symbols, contracts: ids = [] }: Follower, news: News): News => ({
  quotes: news.quotes.filter(({ symbol }) => symbols.includes(symbol)),
  contracts: news.contracts.filter(({ id }) => ids.includes(id)),
});

/** Follows prices until the function it gives back is called, or they end. */
export function join(follower: Follower) {
  followers.add(follower);
  // Another part of the page may already have these
  if (current && covers(current)) {
    const ready = mine(follower, {
      quotes: [...quotes.values()],
      contracts: [...contracts.values()],
    });
    if (ready.quotes.length || ready.contracts.length) {
      queueMicrotask(() => followers.has(follower) && follower.onNews(ready));
    }
  }
  settle();
  return () => {
    if (followers.delete(follower)) settle();
  };
}

/** Everything followed, starting with whoever came last: the page, rather than the bar around it. */
function everything() {
  const all = [...followers].reverse();
  return {
    symbols: new Set(all.flatMap((each) => each.symbols).slice(0, MOST_FOLLOWED)),
    contracts: new Set(all.flatMap((each) => each.contracts ?? []).slice(0, MOST_CONTRACTS)),
  };
}

const covers = ({ asked }: Connection) => {
  const all = everything();
  return (
    [...all.symbols].every((symbol) => asked.symbols.has(symbol)) &&
    [...all.contracts].every((id) => asked.contracts.has(id))
  );
};

/** Opens or closes a connection to fit who's following, once the page has had its say. */
function settle() {
  clearTimeout(gathering);
  gathering = setTimeout(() => {
    if (!followers.size) return stop();
    const latest = next ?? current;
    if (!latest || !covers(latest)) open();
  }, GATHER);
}

function stop() {
  clearTimeout(gathering);
  current?.close();
  next?.close();
  current = next = null;
  quotes = new Map();
  contracts = new Map();
}

/** Ends it for everyone. They ask for themselves from here. */
function end(why: Ending) {
  const all = [...followers];
  followers.clear();
  stop();
  if (why === "lost") restUntil = Date.now() + REST;
  all.forEach((each) => each.onEnd(why));
}

function open() {
  next?.close();
  if (!current) changedAt = Date.now();
  const asked = everything();
  const query = new URLSearchParams({ symbols: [...asked.symbols].join(",") });
  if (asked.contracts.size) query.set("contracts", [...asked.contracts].join(","));
  const stream = new EventSource(`/api/prices/stream?${query}`);
  let silence: ReturnType<typeof setTimeout>;
  const self: Connection = {
    asked,
    close: () => {
      clearTimeout(silence);
      stream.close();
    },
  };
  next = self;

  /** When a new one never starts, the old one carries on for as long as it has what's followed. */
  const lost = () => {
    self.close();
    if (next === self && current && covers(current)) next = null;
    else if (next === self || current === self) end("lost");
  };
  const heard = () => {
    clearTimeout(silence);
    silence = setTimeout(lost, SILENCE);
  };
  heard();

  stream.addEventListener("news", (event: MessageEvent<string>) => {
    const { data: sent } = newsSchema.safeParse(JSON.parse(event.data));
    if (!sent) return lost();
    const news = {
      ...sent,
      quotes: sent.quotes.map((each) => newest(quotes.get(each.symbol), each)),
    };
    heard();
    if (next === self) {
      // It starts with everything, so nothing is missed between the two
      current?.close();
      current = self;
      next = null;
    }
    const fresh = {
      quotes: news.quotes.filter((each) => !same(quotes.get(each.symbol), each)),
      contracts: news.contracts.filter((each) => !same(contracts.get(each.id), each)),
    };
    for (const each of news.quotes) quotes.set(each.symbol, each);
    for (const each of news.contracts) contracts.set(each.id, each);
    if (fresh.quotes.length || fresh.contracts.length) changedAt = Date.now();
    for (const follower of [...followers]) {
      const its = mine(follower, news);
      if (its.quotes.length || its.contracts.length) follower.onNews(its);
    }
  });
  stream.addEventListener("quiet", () => {
    heard();
    if (current !== self) return;
    const now = Date.now();
    if (now - changedAt > SETTLED || now - usedAt > AWAY) return end("quiet");
    for (const follower of [...followers]) follower.onNews({ quotes: [], contracts: [] });
  });
  stream.addEventListener("renew", () => {
    if (current === self && !next) open();
  });
  stream.addEventListener("stopped", (event: MessageEvent<string>) => {
    end(problemSchema.parse(JSON.parse(event.data)));
  });
  stream.addEventListener("error", lost);
}

const same = (one: object | undefined, other: object) =>
  JSON.stringify(one) === JSON.stringify(other);
