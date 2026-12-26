// @vitest-environment node
// SYNTHETIC: every price, token, name and email address here is made up
import type { Role } from "@/features/accounts/lib/access";
import { POST as signInRoute } from "@/app/api/auth/[...path]/route";
import { GET as callback } from "@/app/api/price-sign-in/callback/route";
import { DELETE as remove, POST as connect } from "@/app/api/price-sign-in/route";
import { GET as getEarnings } from "@/app/api/prices/earnings/route";
import { GET as getOptions } from "@/app/api/prices/options/route";
import { GET as getQuotes } from "@/app/api/prices/quotes/route";
import { GET as getCandles } from "@/app/api/prices/candles/route";
import { GET as getChart } from "@/app/api/prices/route";
import { GET as getSearch } from "@/app/api/prices/search/route";
import { GET as getStream } from "@/app/api/prices/stream/route";
import { GET as getWatchlists } from "@/app/api/prices/watchlists/route";
import { makeTables, SECRET, testDatabase } from "@/server/accounts/__tests__/test-database";
import { priceConnection } from "@/server/site-prices";
import { createHash } from "node:crypto";
import { Client } from "pg";
import type { MockInstance } from "vitest";

const HOST = "site.example.com";
const SITE = `https://${HOST}`;
const PASSWORD = "made-up-password";
let cookie = "";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: HOST, cookie }) }));

/** Stands in for moomoo. Each test changes what it needs to. */
const moomoo = {
  scope: "quote:read" as string | undefined,
  registers: true,
  refuseToken: false,
  /** Access tokens moomoo no longer takes. */
  ended: new Set<string>(),
  given: 0,
  challenge: "",
  asked: [] as { path: string; query: URLSearchParams; token: string | null; body: string }[],
  snapshot: {} as object,
  /** Answers by the end of the address, for everything else. */
  others: {} as Record<string, (query: URLSearchParams, body: string) => object | Response>,
  history: (() => ({})) as (query: URLSearchParams) => object,
};

const bar = (time: string, close: number) => ({
  time_key: Date.parse(time),
  date: Number(time.slice(0, 10).replaceAll("-", "")),
  open: close - 1,
  high: close + 2,
  low: close - 2,
  close,
});
const bars = (list: object[], more: object = { has_more: false }, next_time?: number) => ({
  ret_code: 0,
  data: { kline_list: list, next_time },
  pagination: more,
});
const quote = (symbol: string, time: string, more: object = {}) => ({
  code: `US.${symbol}`,
  update_time: Date.parse(time),
  last_price: 101.5,
  bid_price: 101.4,
  ask_price: 101.6,
  prev_close_price: 100,
  ...more,
});
const snapshot = (time: string, more: object = {}) => ({
  ret_code: 0,
  data: { snapshot_list: [quote("QQQ", time, more), quote("SPY", time, more)] },
});

const fake: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  expect(url.origin).toBe("https://webapi.moomoo.com");
  expect(init?.redirect).toBe("error");
  const body = String(init?.body ?? "");
  const token = new Headers(init?.headers).get("authorization");
  moomoo.asked.push({ path: url.pathname, query: url.searchParams, token, body });
  if (url.pathname === "/oauth2/register") {
    return moomoo.registers
      ? Response.json({ client_id: "client-1" })
      : Response.json({ error: "invalid_redirect_uri" }, { status: 400 });
  }
  if (url.pathname === "/oauth2/token") {
    const form = new URLSearchParams(body);
    const first = form.get("grant_type") === "authorization_code";
    const proof = createHash("sha256").update(form.get("code_verifier") ?? "");
    const wrong = first && proof.digest("base64url") !== moomoo.challenge;
    if (moomoo.refuseToken || wrong) return Response.json({}, { status: 400 });
    return Response.json({
      access_token: `access-${++moomoo.given}`,
      expires_in: 7200,
      scope: moomoo.scope,
      ...(first && { refresh_token: "refresh-secret" }),
    });
  }
  if (token && moomoo.ended.has(token)) return Response.json({}, { status: 401 });
  const other = moomoo.others[url.pathname.split("/").at(-1)!]?.(url.searchParams, body);
  if (other) return other instanceof Response ? other : Response.json(other);
  if (url.pathname.endsWith("/snapshot")) return Response.json(moomoo.snapshot);
  return Response.json(moomoo.history(url.searchParams));
};

let database: Awaited<ReturnType<typeof testDatabase>>;
let db: Client;
let logged: MockInstance<typeof console.warn>;
const cookies = {} as Record<Role | "second", string>;

const ask = (address: string, method = "GET", body?: object, headers = {}) =>
  new Request(`${SITE}${address}`, {
    method,
    headers: { host: HOST, origin: SITE, ...headers },
    body: body && JSON.stringify(body),
  });
const chart = async (range = "1d") => {
  const answer = await getChart(ask(`/api/prices?symbol=QQQ&range=${range}`));
  return { status: answer.status, content: await answer.json() };
};
const quotes = async (symbols = "QQQ,SPY") => {
  const answer = await getQuotes(ask(`/api/prices/quotes?symbols=${symbols}`));
  return { status: answer.status, content: await answer.json() };
};
const read = async (route: (request: Request) => Promise<Response>, query = "") => {
  const answer = await route(ask(`/api/prices/any?${query}`));
  return { status: answer.status, content: await answer.json() };
};
const begin = async (way = "return") => {
  const answer = await connect(ask("/api/price-sign-in", "POST", { step: "start", way }));
  const { address, problem } = await answer.json();
  const query = address ? new URL(address).searchParams : new URLSearchParams();
  moomoo.challenge = query.get("code_challenge") ?? "";
  return { answer, problem, address, query };
};
const comeBack = async (query: string) =>
  (await callback(ask(`/api/price-sign-in/callback?${query}`))).headers.get("location");
const connected = async () => {
  const { query } = await begin();
  expect(await comeBack(`code=abc&state=${query.get("state")}`)).toBe(
    "/dashboard/settings?prices=connected",
  );
};
const stored = async () =>
  (await db.query("select pending, saved from price_sign_in order by user_id")).rows;

beforeAll(async () => {
  database = await testDatabase();
  const auth = await makeTables(database.database);
  const { internalAdapter, password } = await auth.$context;
  const people = { admin: "admin", second: "admin", member: "member", viewer: "viewer" };
  vi.stubEnv("SIGN_IN_DATABASE_URL", database.database);
  vi.stubEnv("SIGN_IN_SECRET", SECRET);
  live();
  let callers = 0;
  for (const [name, role] of Object.entries(people)) {
    const email = `${name}@example.com`;
    const { id } = await internalAdapter.createUser({ email, name, role }, { method: "admin" });
    await internalAdapter.linkAccount({
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await password.hash(PASSWORD),
    });
    const answer = await signInRoute(
      new Request(`${SITE}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: HOST,
          "x-forwarded-host": HOST,
          origin: SITE,
          "x-vercel-forwarded-for": `10.0.0.${++callers}`,
        },
        body: JSON.stringify({ email, password: PASSWORD }),
      }),
    );
    expect(answer.status).toBe(200);
    cookies[name as Role] = answer.headers
      .getSetCookie()
      .map((each) => each.split(";")[0])
      .join("; ");
  }
  db = new Client({ connectionString: database.database });
  await db.connect();
}, 60_000);
afterAll(async () => {
  await db?.end();
  await database?.remove();
  vi.unstubAllEnvs();
});

/** What Vercel sets on the live site. */
function live() {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", HOST);
  vi.stubEnv("REAL_PRICES", undefined);
}

beforeEach(async () => {
  live();
  vi.stubEnv("SIGN_IN_SECRET", SECRET);
  vi.stubGlobal("fetch", vi.fn(fake));
  logged = vi.spyOn(console, "warn").mockImplementation(() => {});
  // Thursday 8 January 2026, 10:00:30 in New York
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  Object.assign(moomoo, {
    scope: "quote:read",
    registers: true,
    refuseToken: false,
    ended: new Set(),
    asked: [],
    others: {},
    snapshot: snapshot("2026-01-08T15:00:20Z"),
    history: () => bars([bar("2026-01-07T21:00:00Z", 100)]),
  });
  cookie = cookies.admin;
  await db.query("drop table if exists price_sign_in");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("who sees real prices on the live site", () => {
  it("gives an admin samples until they connect, then real prices", async () => {
    expect((await chart()).content.source).toBeNull();
    expect((await quotes()).status).toBe(404);
    expect(moomoo.asked).toHaveLength(0);
    await connected();
    expect((await chart()).content).toMatchObject({ source: "moomoo", asked: true });
    expect((await quotes()).content.quotes).toHaveLength(2);
  });

  it("never gives one person's prices to anyone else", async () => {
    await connected();
    moomoo.asked = [];
    for (const [name, expected] of [
      ["second", 404],
      ["member", 403],
      ["viewer", 403],
    ] as const) {
      cookie = cookies[name];
      expect((await chart()).content.source, name).toBeNull();
      const drawn = await getCandles(ask("/api/prices/candles?symbol=QQQ&size=1"));
      expect((await drawn.json()).source, name).toBeNull();
      expect((await quotes()).status, name).toBe(expected);
      for (const route of [getWatchlists, getSearch, getOptions, getStream]) {
        expect((await read(route, "symbol=QQQ&text=a&symbols=QQQ")).status, name).toBe(expected);
      }
    }
    cookie = "";
    expect((await chart()).status).toBe(401);
    expect((await quotes()).status).toBe(401);
    expect(moomoo.asked).toHaveLength(0);
  });

  it.each<[string, () => void]>([
    ["a preview", () => vi.stubEnv("VERCEL_ENV", "preview")],
    ["somewhere that isn't Vercel", () => vi.stubEnv("VERCEL", undefined)],
    ["another address", () => vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "other.example.com")],
    ["a site that doesn't know its name", () => vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "")],
  ])("shows samples on %s, even once connected", async (_, change) => {
    await connected();
    moomoo.asked = [];
    change();
    expect((await chart()).content.source).toBeNull();
    expect((await quotes()).status).toBe(404);
    expect(await priceConnection({ headers: new Headers({ host: HOST }) })).toBeNull();
    expect(moomoo.asked).toHaveLength(0);
  });

  it("shows samples when sign-in is off, because nobody is an admin then", async () => {
    await connected();
    moomoo.asked = [];
    vi.stubEnv("SIGN_IN_SECRET", "");
    vi.stubEnv("SIGN_IN_DATABASE_URL", "");
    expect((await chart()).content.source).toBeNull();
    expect((await quotes()).status).toBe(404);
    vi.stubEnv("SIGN_IN_DATABASE_URL", database.database);
    expect(moomoo.asked).toHaveLength(0);
  });
});

describe("prices sent as they change", () => {
  /** Reads one event at a time. */
  const events = (answer: Response) => {
    const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
    return async () => {
      const { value = "", done } = await reader.read();
      const [, event, data] = /^event: (\w+)\ndata: (.*)\n\n$/.exec(value) ?? [];
      return done ? null : { event, data: JSON.parse(data) };
    };
  };

  it("sends moomoo's pushes on to the admin who connected it, and hangs up with the page", async () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket extends EventTarget {
      sent: string[] = [];
      close = vi.fn();
      constructor(public address: string) {
        super();
        sockets.push(this);
        setTimeout(() => this.dispatchEvent(new Event("open")));
      }
      send = (text: string) => this.sent.push(text);
    }
    vi.stubGlobal("WebSocket", FakeSocket);
    const push = (content: object) =>
      sockets[0].dispatchEvent(new MessageEvent("message", { data: JSON.stringify(content) }));
    await connected();
    const page = new AbortController();
    const asked = new Request(`${SITE}/api/prices/stream?symbols=QQQ,SPY`, {
      headers: { host: HOST },
      signal: page.signal,
    });
    const answer = await getStream(asked);
    expect(answer.headers.get("content-type")).toBe("text/event-stream");
    expect(answer.headers.get("cache-control")).toMatch(/no-store/);
    const next = events(answer);
    const first = await next();
    expect(first?.event).toBe("news");
    expect(first?.data.quotes).toHaveLength(2);
    await vi.waitFor(() => expect(sockets[0]?.sent).toHaveLength(1));
    // Only ever a sign-in with the reading permission
    expect(JSON.parse(sockets[0].sent[0])).toMatchObject({ action: "auth" });
    push({ session_id: "1" });
    expect(JSON.parse(sockets[0].sent[1])).toEqual({
      action: "subscribe",
      quote: ["US.QQQ", "US.SPY"],
    });
    push({
      type: "QUOTE",
      symbol: "US.QQQ",
      data: { data_time_ms: Date.parse("2026-01-08T15:00:21Z"), last_price: 102.25 },
    });
    const second = await next();
    expect(second?.data.quotes).toMatchObject([{ symbol: "QQQ", last: 102.25, bid: 101.4 }]);
    page.abort();
    expect(await next()).toBeNull();
    expect(sockets[0].close).toHaveBeenCalled();
  });

  it("says why when moomoo refuses, and refuses what can't be followed", async () => {
    await connected();
    moomoo.snapshot = { ret_code: -9 };
    const next = events(await getStream(ask("/api/prices/stream?symbols=QQQ")));
    const said = await next();
    expect(said?.event).toBe("stopped");
    expect(said?.data.problem).toMatch(/can’t see these prices/);
    expect(await next()).toBeNull();
    for (const query of ["", "symbols=qqq", "symbols=QQQ&contracts=../account"]) {
      expect((await getStream(ask(`/api/prices/stream?${query}`))).status, query).toBe(400);
    }
  });
});

describe("connecting", () => {
  it("asks moomoo's own page, and to come back to this site", async () => {
    const { address, query } = await begin();
    expect(address).toMatch(/^https:\/\/webapi\.moomoo\.com\/oauth2\/authorize\/confirm\?/);
    expect(query.get("redirect_uri")).toBe(`${SITE}/api/price-sign-in/callback`);
    expect(query.get("code_challenge_method")).toBe("S256");
    expect(JSON.parse(moomoo.asked[0].body).redirect_uris).toEqual([query.get("redirect_uri")]);
  });

  it("works by copying the address when moomoo won't come back here", async () => {
    moomoo.registers = false;
    const refused = await begin();
    expect(refused.answer.status).toBe(502);
    expect(refused.problem).toMatch(/other way/);
    moomoo.registers = true;
    const { query } = await begin("copy");
    expect(query.get("redirect_uri")).toBe("http://localhost:60355/callback");
    const finish = (address: string) =>
      connect(ask("/api/price-sign-in", "POST", { step: "finish", address }));
    expect((await finish("nonsense here")).status).toBe(400);
    const address = `http://localhost:60355/callback?code=abc&state=${query.get("state")}`;
    expect(await (await finish(address)).json()).toEqual({ done: true });
    expect((await chart()).content.source).toBe("moomoo");
  });

  it.each(["trade:write", "quote:read trade:read", "quote:read quote:write"])(
    "keeps nothing when the approval is for %s",
    async (scope) => {
      moomoo.scope = scope;
      const { query } = await begin();
      const outcome = await comeBack(`code=abc&state=${query.get("state")}`);
      expect(outcome).toBe("/dashboard/settings?prices=wide");
      expect((await stored())[0].saved).toBeNull();
      expect((await chart()).content.source).toBeNull();
    },
  );

  it("keeps nothing when reading prices wasn't approved, or moomoo doesn't say", async () => {
    for (const scope of ["", undefined]) {
      moomoo.scope = scope;
      const { query } = await begin();
      const outcome = await comeBack(`code=abc&state=${query.get("state")}`);
      expect(outcome).toBe("/dashboard/settings?prices=refused");
    }
    const { query } = await begin();
    expect(await comeBack(`error=access_denied&state=${query.get("state")}`)).toMatch(/refused$/);
    expect((await stored())[0].saved).toBeNull();
  });

  it("refuses a wrong state, a second use, a late answer and somebody else's", async () => {
    const failed = "/dashboard/settings?prices=failed";
    expect(await comeBack("code=abc&state=guess")).toBe(failed);
    const { query } = await begin();
    const right = `code=abc&state=${query.get("state")}`;
    expect(await comeBack("code=abc&state=guess")).toBe(failed);
    cookie = cookies.second;
    expect(await comeBack(right)).toBe(failed);
    cookie = cookies.member;
    expect(await comeBack(right)).toBe(failed);
    cookie = cookies.admin;
    expect(await comeBack(right)).toMatch(/connected$/);
    expect(await comeBack(right)).toBe(failed);

    const late = await begin();
    vi.setSystemTime(Date.now() + 16 * 60_000);
    expect(await comeBack(`code=abc&state=${late.query.get("state")}`)).toBe(failed);
  });

  it("refuses another site's page and anyone who isn't an admin", async () => {
    await connected();
    const start = { step: "start", way: "return" };
    const elsewhere = { origin: "https://elsewhere.example" };
    expect((await connect(ask("/api/price-sign-in", "POST", start, elsewhere))).status).toBe(403);
    expect((await remove(ask("/api/price-sign-in", "DELETE", undefined, elsewhere))).status).toBe(
      403,
    );
    cookie = cookies.member;
    expect((await connect(ask("/api/price-sign-in", "POST", start))).status).toBe(403);
    expect((await remove(ask("/api/price-sign-in", "DELETE"))).status).toBe(403);
    expect((await stored())[0].saved).not.toBeNull();
  });

  it("forgets the permission when disconnected, and with its account", async () => {
    await connected();
    expect((await remove(ask("/api/price-sign-in", "DELETE"))).status).toBe(200);
    expect(await stored()).toEqual([]);
    expect((await chart()).content.source).toBeNull();
    const links = await db.query(
      "select confdeltype from pg_constraint where conrelid = 'price_sign_in'::regclass and contype = 'f'",
    );
    expect(links.rows).toEqual([{ confdeltype: "c" }]);
  });
});

describe("the saved permission", () => {
  it("is encrypted, and useless to another account or with another secret", async () => {
    await connected();
    const [{ saved }] = await stored();
    for (const text of [saved, Buffer.from(saved, "base64").toString("latin1")]) {
      expect(text).not.toMatch(/refresh-secret|access-|client-1/);
    }
    const second = await db.query(`select id from "user" where email = 'second@example.com'`);
    await db.query("insert into price_sign_in (user_id, saved) values ($1, $2)", [
      second.rows[0].id,
      saved,
    ]);
    cookie = cookies.second;
    expect((await chart()).content.source).toBeNull();
  });

  it("is renewed before it ends, and once more if moomoo turns it down early", async () => {
    await connected();
    const first = `Bearer access-${moomoo.given}`;
    await quotes();
    expect(moomoo.asked.at(-1)?.token).toBe(first);
    vi.setSystemTime(Date.now() + 118 * 60_000);
    expect((await quotes()).status).toBe(200);
    const second = `Bearer access-${moomoo.given}`;
    expect(second).not.toBe(first);
    expect(moomoo.asked.at(-1)?.token).toBe(second);
    const given = moomoo.given;
    await quotes();
    expect(moomoo.given).toBe(given);

    moomoo.ended.add(second);
    expect((await quotes()).status).toBe(200);
    expect(moomoo.given).toBe(given + 1);
  });

  it("asks the owner to connect again when moomoo has ended it, and shows no samples", async () => {
    await connected();
    vi.setSystemTime(Date.now() + 3 * 60 * 60_000);
    moomoo.refuseToken = true;
    for (const { status, content } of [await chart(), await quotes()]) {
      expect(status).toBe(503);
      expect(content.problem).toMatch(/Connect again on the Settings page/);
    }
  });

  it("isn't used if a renewal turns out to be wider", async () => {
    await connected();
    vi.setSystemTime(Date.now() + 3 * 60 * 60_000);
    moomoo.scope = "quote:read trade:write";
    expect((await quotes()).status).toBe(503);
    expect(moomoo.asked.at(-1)?.path).toBe("/oauth2/token");
  });
});

describe("prices", () => {
  // Thursday 8 January 2026, 10:00:30 in New York
  const NOW = Date.parse("2026-01-08T15:00:30Z");
  const at = (time: string) => Date.parse(time) / 1000;
  /** Connects first, because the session has to be younger than the made-up time. */
  const open = async () => {
    await connected();
    vi.setSystemTime(NOW);
    // The session and the token were made later than this, so neither has ended
    moomoo.asked = [];
  };

  it("shows the latest day by the minute, without the minute that hasn't ended", async () => {
    await open();
    const daily = [
      bar("2026-01-06T21:00:00Z", 97),
      bar("2026-01-07T21:00:00Z", 98),
      bar("2026-01-08T21:00:00Z", 99),
    ];
    moomoo.history = (query) => {
      if (query.get("ktype") === "2") return bars(daily);
      return query.has("page_token")
        ? bars([bar("2026-01-08T00:59:00Z", 1), bar("2026-01-08T09:00:00Z", 100)].map(fixed), {
            has_more: true,
          })
        : bars([bar("2026-01-08T14:59:00Z", 101), bar("2026-01-08T15:00:00Z", 102)], {
            has_more: true,
            next_page_token: "next",
          });
    };
    // 19:59 in New York is still the day before
    const fixed = (each: ReturnType<typeof bar>) =>
      each.close === 1 ? { ...each, date: 20260107 } : each;
    const { content } = await chart();
    expect(content.minutes).toBe(1);
    expect(content.bars).toEqual([
      [at("2026-01-08T09:00:00Z"), 99, 102, 98, 100],
      [at("2026-01-08T14:59:00Z"), 100, 103, 99, 101],
    ]);
    // Today hasn't closed, so its price isn't one to compare with
    expect(content.closes).toEqual([
      { day: "2026-01-07", price: 98 },
      { day: "2026-01-06", price: 97 },
    ]);
    const minutes = moomoo.asked.filter(({ query }) => query.get("ktype") === "1");
    expect(minutes).toHaveLength(2);
    expect(Object.fromEntries(minutes[0].query)).toEqual({
      ktype: "1",
      num: "370",
      autype: "0",
      extended_time: "1",
      end: "2026-01-08T15:00:30Z",
    });
  });

  it("goes back as far as each longer range, a page at a time", async () => {
    await open();
    const day = 86_400_000;
    moomoo.history = (query) => {
      const end = Number(query.get("next_time") ?? NOW - day);
      const list = Array.from({ length: 370 }, (_, index) =>
        bar(new Date(end - (369 - index) * day).toISOString(), 100),
      );
      return bars(list, { has_more: true }, end - 370 * day);
    };
    const { content } = await chart("2y");
    expect(content.minutes).toBeNull();
    expect(content.bars).toHaveLength(731);
    expect(moomoo.asked).toHaveLength(2);
    expect(moomoo.asked[0].query.get("end")).toBe("2026-01-08");
    expect(moomoo.asked[0].query.get("extended_time")).toBe("0");
    expect(moomoo.asked[1].query.get("next_time")).toBe(String(NOW - day - 370 * day));
  });

  const candles = async (query: string) => {
    const answer = await getCandles(ask(`/api/prices/candles?symbol=QQQ&${query}`));
    return { status: answer.status, content: await answer.json() };
  };

  it("gives candles before a time, and says when there are none left", async () => {
    await open();
    moomoo.history = () =>
      bars([bar("2026-01-07T14:30:00Z", 100), bar("2026-01-07T14:35:00Z", 101)]);
    const before = at("2026-01-07T14:35:00Z");
    const { content } = await candles(`size=5&before=${before}`);
    expect(content).toEqual({
      source: "moomoo",
      asked: true,
      minutes: 5,
      bars: [[at("2026-01-07T14:30:00Z"), 99, 102, 98, 100, null]],
      more: true,
    });
    expect(Object.fromEntries(moomoo.asked[0].query)).toMatchObject({
      ktype: "6",
      extended_time: "1",
      end: "2026-01-07T14:35:00Z",
    });
    moomoo.history = () => bars([]);
    expect((await candles("size=day&before=1000000000")).content).toMatchObject({
      bars: [],
      more: false,
    });
    expect((await candles("size=day")).status).toBe(503);
  });

  it("says how much traded, in shares", async () => {
    await open();
    const traded = { ...bar("2026-01-07T14:30:00Z", 100), volume: 12345 };
    moomoo.history = () => {
      const found = bars([traded, bar("2026-01-07T14:35:00Z", 101)]);
      return { ...found, data: { ...found.data, volume_precision: 1 } };
    };
    const { content } = await candles("size=5");
    expect(content.bars.map((each: number[]) => each[5])).toEqual([1234.5, null]);
  });

  it("moves bars named after their end back to their start", async () => {
    await open();
    moomoo.history = () =>
      bars([
        bar("2026-01-07T15:00:00Z", 100),
        bar("2026-01-07T21:00:00Z", 101),
        bar("2026-01-08T15:00:00Z", 102),
        // This one hasn't ended
        bar("2026-01-08T15:30:00Z", 103),
      ]);
    const { content } = await candles("size=30");
    expect(content.bars.map(([starts]: number[]) => starts)).toEqual(
      ["2026-01-07T14:30:00Z", "2026-01-07T20:30:00Z", "2026-01-08T14:30:00Z"].map(at),
    );
  });

  it.each([
    ["before the open", "2026-01-08T13:00:00Z", 111, 101.5],
    ["in the main session", "2026-01-08T15:00:20Z", 101.5, 100],
    ["after the close", "2026-01-08T22:00:00Z", 122, 100],
    ["overnight", "2026-01-09T02:00:00Z", 133, 101.5],
  ])("gives the newest price %s", async (_, time, last, before) => {
    await open();
    const more = { pre_price: 111, after_price: 122, overnight_price: 133 };
    moomoo.snapshot = snapshot(time, more);
    const { content } = await quotes();
    expect(content.quotes[0]).toEqual({
      symbol: "QQQ",
      last,
      lastAt: at(time),
      bid: 101.4,
      ask: 101.6,
      before,
    });
    expect(JSON.parse(moomoo.asked[0].body)).toEqual({ code_list: ["US.QQQ", "US.SPY"] });
  });

  it("doesn't give a price that has no time", async () => {
    await open();
    moomoo.snapshot = snapshot("1970-01-01T00:00:00Z");
    expect((await quotes()).content.quotes[0]).toMatchObject({ last: null, lastAt: null });
  });

  it.each([
    ["it refuses", { ret_code: -9, ret_msg: "permission_denied" }, /can’t see these/],
    ["it's busy, in its shorter form", { code: -11, message: "limited" }, /too many requests/],
    ["its answer makes no sense", { ret_code: 0, data: [] }, /can’t be read/],
    ["it gives nothing", { ret_code: 0, data: { snapshot_list: [] } }, /no live prices/],
  ])("says why when %s", async (_, content, reason) => {
    await open();
    moomoo.snapshot = content;
    const answer = await quotes();
    expect(answer.status).toBe(503);
    expect(answer.content.problem).toMatch(reason);
  });

  it("shows a problem, never samples, when moomoo can't be reached", async () => {
    await open();
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect((await chart()).status).toBe(503);
    expect((await chart()).content.problem).toMatch(/Can’t reach moomoo/);
  });

  it("leaves a share empty when moomoo gives nothing for it, and keeps the rest", async () => {
    await open();
    const { content } = await quotes("QQQ,BRK.B");
    expect(content.quotes[0]).toMatchObject({ symbol: "QQQ", last: 101.5 });
    expect(content.quotes[1]).toMatchObject({ symbol: "BRK.B", last: null, bid: null });
    expect(JSON.parse(moomoo.asked[0].body)).toEqual({ code_list: ["US.QQQ", "US.BRK.B"] });
  });

  it("never sends on something that isn't a US share", async () => {
    await open();
    for (const symbols of ["", "QQQ,../x", "HK.00700", "qqq"]) {
      expect((await quotes(symbols)).status, symbols).toBe(400);
    }
    expect((await read(getOptions, "symbol=QQQ/..")).status).toBe(400);
    expect((await read(getOptions, "symbol=QQQ&date=soon")).status).toBe(400);
    expect((await read(getSearch, "text=+")).status).toBe(400);
    expect(moomoo.asked).toHaveLength(0);
  });

  it("tries once more when moomoo is busy, and logs why without naming the share", async () => {
    await open();
    let busy = 1;
    const history = () => bars([bar("2026-01-08T14:58:00Z", 100)]);
    moomoo.history = () => (busy-- > 0 ? { ret_code: -11 } : history());
    expect((await chart()).status).toBe(200);
    expect(logged.mock.calls).toEqual([["moomoo history-kline: code -11"]]);
    // Being told no isn't something that passes
    moomoo.history = () => ({ ret_code: -12 });
    moomoo.asked = [];
    expect((await chart("6m")).content.problem).toMatch(/used up/);
    expect(moomoo.asked).toHaveLength(1);
  });

  it("has a chart for any share once connected, and samples of two without", async () => {
    const other = () => getChart(ask("/api/prices?symbol=AAPL&range=6m"));
    expect((await other()).status).toBe(400);
    await open();
    expect((await other()).status).toBe(200);
    expect(moomoo.asked.at(-1)?.path).toBe("/api/v1.0/quote/US.AAPL/history-kline");
  });
});

describe("watchlists", () => {
  const listed = (code: string, stock_type: string) => ({
    code,
    name: `Made-up ${code}`,
    stock_type,
  });

  it("reads the owner's own, and keeps the US shares and funds", async () => {
    await connected();
    moomoo.asked = [];
    moomoo.others = {
      "user-security-group": () => ({
        ret_code: 0,
        data: { group_list: [{ group_name: "All" }, { group_name: "Tech & more" }] },
      }),
      "user-security": () => ({
        ret_code: 0,
        data: {
          security_list: [
            listed("US.AAPL", "STOCK"),
            listed("US.BRK.B", "STOCK"),
            listed("HK.00700", "STOCK"),
            listed("US.AAPL270115C200000", "DRVT"),
            listed("US..SPX", "IDX"),
          ],
        },
      }),
    };
    expect((await read(getWatchlists)).content).toEqual({ names: ["All", "Tech & more"] });
    expect((await read(getWatchlists, "name=Tech+%26+more")).content).toEqual({
      shares: [
        { symbol: "AAPL", name: "Made-up US.AAPL" },
        { symbol: "BRK.B", name: "Made-up US.BRK.B" },
      ],
      others: 3,
    });
    expect(moomoo.asked.at(-1)?.query.get("group_name")).toBe("Tech & more");
    // Only ever read
    expect(moomoo.asked.every(({ body }) => body === "")).toBe(true);
  });

  it("still shows the rest when one entry can't be read, and an empty list as empty", async () => {
    await connected();
    const list = (security_list: unknown) => {
      moomoo.others = { "user-security": () => ({ ret_code: 0, data: { security_list } }) };
      return read(getWatchlists, "name=All");
    };
    expect((await list([{ code: 5 }, listed("US.AAPL", "STOCK")])).content).toEqual({
      shares: [{ symbol: "AAPL", name: "Made-up US.AAPL" }],
      others: 1,
    });
    expect((await list(null)).content).toEqual({ shares: [], others: 0 });
  });

  it("logs which part of an answer can't be read, and nothing it said", async () => {
    await connected();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    moomoo.others = {
      "user-security": () => ({ ret_code: 0, data: { security_list: "a private list" } }),
    };
    expect((await read(getWatchlists, "name=All")).status).toBe(503);
    expect(warn.mock.calls).toEqual([
      ["moomoo answer: can't be read at data.security_list, invalid_type"],
    ]);
    warn.mockRestore();
  });

  it.each([
    ["with a code", () => Response.json({ ret_code: -9 })],
    ["with 403", () => Response.json({}, { status: 403 })],
    ["with 401", () => Response.json({}, { status: 401 })],
  ])(
    "says so when the permission doesn't cover them, %s, and leaves prices working",
    async (_, no) => {
      await connected();
      const { given } = moomoo;
      moomoo.others = { "user-security-group": no };
      const { status, content } = await read(getWatchlists);
      expect(status).toBe(503);
      expect(content.problem).toMatch(/didn’t let this site read your watchlists/);
      expect(moomoo.given).toBe(given);
      expect((await quotes()).status).toBe(200);
    },
  );

  it("finds shares, leaving out what can't be shown", async () => {
    await connected();
    const item = (code: string, sec_type: string) => ({ code, name: "Made-up", sec_type });
    moomoo.others = {
      "search-quote": () => ({
        ret_code: 0,
        data: { items: [item("US.AAPL", "STOCK"), item("HK.1", "STOCK"), item("US.X", "BOND")] },
      }),
    };
    const { content } = await read(getSearch, "text=apple");
    expect(content).toEqual({ shares: [{ symbol: "AAPL", name: "Made-up" }] });
  });
});

describe("options", () => {
  const listed = (strike: number, option_type: string, strike_time: string) => ({
    code: `US.QQQ${option_type}${strike}`,
    option_type,
    strike_price: strike,
    strike_time,
  });
  const open = async () => {
    await connected();
    vi.setSystemTime(Date.parse("2026-01-08T15:00:30Z"));
    moomoo.asked = [];
    const strikes = Array.from({ length: 60 }, (_, index) => 71.5 + index);
    moomoo.others = {
      "option-expiration": () => ({
        ret_code: 0,
        data: {
          expiration_list: ["2026-01-07", "2026-01-16", "2026-01-08", "2026-01-16"].map(
            (strike_time) => ({ strike_time }),
          ),
        },
      }),
      "option-chain": (query) => ({
        ret_code: 0,
        data: {
          option_chain: strikes.flatMap((strike) =>
            ["CALL", "PUT"].map((kind) => listed(strike, kind, query.get("start")!)),
          ),
        },
      }),
      snapshot: (_, body) => {
        const codes: string[] = JSON.parse(body).code_list;
        if (codes[0] === "US.QQQ") return snapshot("2026-01-08T15:00:20Z");
        const priced = {
          code: "US.QQQCALL101.5",
          update_time: Date.parse("2026-01-08T14:00:00Z"),
          bid_price: "2.4",
          ask_price: 2.5,
          volume: 12,
          option_open_interest: 340,
          option_implied_volatility: 25.5,
        };
        return { ret_code: 0, data: { snapshot_list: [priced] } };
      },
    };
  };

  it("gives the next expiry's strikes nearest the share price", async () => {
    await open();
    const { content } = await read(getOptions, "symbol=QQQ");
    expect(content).toMatchObject({ source: "moomoo", symbol: "QQQ", share: 101.5 });
    expect(content.expiries).toEqual([
      { date: "2026-01-08", days: 0 },
      { date: "2026-01-16", days: 8 },
    ]);
    expect(content.expiry.date).toBe("2026-01-16");
    const { contracts } = content.expiry;
    expect(contracts).toHaveLength(40);
    expect(contracts[0].strike).toBeGreaterThan(85);
    expect(contracts.at(-1).strike).toBeLessThan(118);
    expect(contracts.find(({ id }: { id: string }) => id === "US.QQQCALL101.5")).toEqual({
      id: "US.QQQCALL101.5",
      kind: "call",
      strike: 101.5,
      bid: 2.4,
      ask: 2.5,
      volatility: 0.255,
      volume: 12,
      open: 340,
    });
    expect(contracts[0]).toMatchObject({ bid: null, ask: null, volatility: null });
  });

  it("gives the expiry asked for", async () => {
    await open();
    const { content } = await read(getOptions, "symbol=QQQ&date=2026-01-08");
    expect(content.expiry).toMatchObject({ date: "2026-01-08", days: 0 });
  });

  it("says when the account can't see option prices", async () => {
    await open();
    const { snapshot: prices } = moomoo.others;
    moomoo.others.snapshot = (query, body) =>
      body.includes("CALL") ? { ret_code: -9 } : prices(query, body);
    const { status, content } = await read(getOptions, "symbol=QQQ");
    expect(status).toBe(503);
    expect(content.problem).toMatch(/can’t see option prices/);
  });
});

describe("earnings dates", () => {
  const listed = (code: string, earnings_date: string, more: object = {}) => ({
    code,
    name: `Made-up ${code}`,
    earnings_date,
    pub_type: "AFTER",
    period_text: "2025Q4",
    ...more,
  });
  const open = async (items: unknown[]) => {
    await connected();
    vi.setSystemTime(Date.parse("2026-01-08T15:00:30Z"));
    moomoo.asked = [];
    moomoo.others = { "earnings-calendar": () => ({ ret_code: 0, data: { items } }) };
  };

  it("asks for the rest of the month a week at a time, and keeps US companies", async () => {
    await open([
      listed("US.QQQ", "2026-01-09"),
      listed("US.SPY", "2026-01-08", { pub_type: "REGULAR", period_text: null }),
      listed("HK.00001", "2026-01-08"),
      { code: 5 },
    ]);
    const { status, content } = await read(getEarnings, "month=2026-01");
    expect(status).toBe(200);
    const asked = moomoo.asked.map(({ query }) => [query.get("begin_date"), query.get("end_date")]);
    expect(asked).toEqual([
      ["2026-01-08", "2026-01-14"],
      ["2026-01-15", "2026-01-21"],
      ["2026-01-22", "2026-01-28"],
      ["2026-01-29", "2026-01-31"],
    ]);
    expect(content.source).toBe("moomoo");
    expect(content.events.slice(0, 2)).toEqual([
      {
        id: "earnings-SPY-2026-01-08",
        title: "SPY earnings",
        about: "Made-up US.SPY",
        topic: "Earnings",
        day: "2026-01-08",
        time: null,
      },
      {
        id: "earnings-QQQ-2026-01-09",
        title: "QQQ earnings",
        about: "Made-up US.QQQ, Q4 2025",
        topic: "Earnings",
        day: "2026-01-09",
        time: null,
        when: "after the US market closes",
      },
    ]);
  });

  it("leaves out a name in Chinese, and keeps the symbol", async () => {
    await open([listed("US.QQQ", "2026-01-09", { name: "示例公司" })]);
    const { content } = await read(getEarnings, "month=2026-01");
    expect(content.events[0]).toMatchObject({ title: "QQQ earnings", about: "Q4 2025" });
  });

  it.each(["", "2026-13", "2025-12", "2026-09"])("refuses a month like %j", async (month) => {
    await open([]);
    expect((await read(getEarnings, `month=${month}`)).status).toBe(400);
    expect(moomoo.asked).toHaveLength(0);
  });

  it("gives them to nobody but the admin who connected", async () => {
    await open([]);
    vi.useRealTimers();
    moomoo.asked = [];
    cookie = cookies.second;
    expect((await read(getEarnings, "month=2026-01")).status).toBe(404);
    cookie = cookies.viewer;
    expect((await read(getEarnings, "month=2026-01")).status).toBe(403);
    expect(moomoo.asked).toHaveLength(0);
  });
});
