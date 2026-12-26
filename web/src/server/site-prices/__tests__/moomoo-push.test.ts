// @vitest-environment node
// SYNTHETIC: every price here is made up
import type { MoomooClient } from "../moomoo-client";
import { pushed } from "../moomoo-push";
import { codeOf, quoteOf } from "../moomoo-snapshot";

// 10:00 in New York
const NOW = Date.UTC(2026, 0, 8, 15);
let asked: number;
let answer: () => object[] | Promise<object[]>;
let sockets: FakeSocket[];
let page: AbortController;

class FakeSocket extends EventTarget {
  sent: { action: string; quote?: string[]; order_book?: string[]; data?: object }[] = [];
  closed = false;
  constructor(readonly address: string) {
    super();
    sockets.push(this);
  }
  send = (text: string) => this.sent.push(JSON.parse(text));
  close = () => {
    this.closed = true;
  };
  says = (content: object) =>
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(content) }));
  signsIn = () => {
    this.dispatchEvent(new Event("open"));
    this.says({ session_id: "1" });
  };
}

const share = (code: string, last: number, at = NOW) => ({
  code,
  update_time: at,
  last_price: last,
  bid_price: last - 0.1,
  ask_price: last + 0.1,
  prev_close_price: 100,
});
const client = {
  access: async () => "made-up-token",
  ask: async () => {
    asked++;
    return { ret_code: 0, data: { snapshot_list: await answer() } };
  },
} as unknown as MoomooClient;

const follow = (prices: string[], books: string[] = []) => {
  const news = pushed(client, { prices, books }, page.signal);
  return async () => {
    const { value } = await news.next();
    return value && Object.fromEntries(value);
  };
};
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
const price = (symbol: string, last: number, at: number, more: object = {}) => ({
  type: "QUOTE",
  symbol,
  data: { data_time_ms: at, last_price: last, ...more },
});

beforeEach(() => {
  asked = 0;
  sockets = [];
  page = new AbortController();
  answer = () => [share("US.QQQ", 101)];
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  page.abort();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("gives a pushed price at once, without waiting for the next time it asks", async () => {
  const next = follow(["US.QQQ"]);
  expect((await next())!["US.QQQ"]).toMatchObject({ last_price: 101 });
  const coming = next();
  await pass(0);
  expect(sockets[0].address).toBe("wss://webapi-quote.moomoo.com/ws");
  sockets[0].signsIn();
  expect(sockets[0].sent).toEqual([
    { action: "auth", data: { auth_type: "oauth2", authorization: "Bearer made-up-token" } },
    { action: "subscribe", quote: ["US.QQQ"] },
  ]);
  sockets[0].says(price("US.QQQ", 101.5, NOW + 50));
  expect((await coming)!["US.QQQ"]).toMatchObject({ last_price: 101.5, bid_price: 100.9 });
  expect(asked).toBe(1);
});

it("never goes back to an older price, pushed or asked for", async () => {
  const next = follow(["US.QQQ"]);
  await next();
  const coming = next();
  await pass(0);
  sockets[0].signsIn();
  sockets[0].says(price("US.QQQ", 102, NOW + 2000));
  await coming;
  const later = next();
  sockets[0].says(price("US.QQQ", 99, NOW + 1000));
  // This has an older price, and a newer bid
  answer = () => [{ ...share("US.QQQ", 101, NOW + 1500), bid_price: 101.9 }];
  await pass(3.2);
  expect((await later)!["US.QQQ"]).toMatchObject({ last_price: 102, bid_price: 101.9 });
});

it("still gives prices every few seconds when moomoo pushes nothing", async () => {
  const next = follow(["US.QQQ"]);
  await next();
  const coming = next();
  await pass(0);
  sockets[0].dispatchEvent(new Event("open"));
  sockets[0].says({ id: "1", code: 4002, msg: "Authentication failed" });
  expect(sockets[0].closed).toBe(true);
  answer = () => [share("US.QQQ", 103, NOW + 3000)];
  await pass(3);
  expect((await coming)!["US.QQQ"]).toMatchObject({ last_price: 103 });
  // It was refused, so trying again wouldn't help
  sockets[0].dispatchEvent(new Event("close"));
  await pass(20);
  expect(sockets).toHaveLength(1);
});

it("connects again after losing the connection, and hangs up when the page has gone", async () => {
  const next = follow(["US.QQQ"]);
  await next();
  const coming = next();
  await pass(0);
  sockets[0].dispatchEvent(new Event("close"));
  await pass(5);
  expect(sockets).toHaveLength(2);
  page.abort();
  expect(await coming).toBeUndefined();
  expect(sockets[1].closed).toBe(true);
  const before = asked;
  await pass(30);
  expect(asked).toBe(before);
  expect(sockets).toHaveLength(2);
});

it("carries on after one failure and stops after two, saying why", async () => {
  const next = follow(["US.QQQ"]);
  await next();
  const coming = next();
  const refused = expect(coming).rejects.toThrow("Made-up failure.");
  answer = () => Promise.reject(new Error("Made-up failure."));
  await pass(3);
  answer = () => [share("US.QQQ", 101)];
  await pass(3);
  answer = () => Promise.reject(new Error("Made-up failure."));
  await pass(6);
  await refused;
  expect(sockets.every(({ closed }) => closed)).toBe(true);
});

it("asks for a few at a time, no more than the smallest account may have, options first", async () => {
  const shares = Array.from({ length: 150 }, (_, index) => `US.S${index}`);
  const options = Array.from({ length: 40 }, (_, index) => `US.O${index}`);
  const next = follow(shares, options);
  await next();
  void next();
  await pass(0);
  sockets[0].signsIn();
  // Options may not be allowed while shares are
  sockets[0].says({ ret_code: -9 });
  for (let count = 0; count < 10; count++) sockets[0].says({ ret_code: 0 });
  const [, ...requests] = sockets[0].sent;
  expect(requests.map((each) => (each.order_book ?? each.quote)!.length)).toEqual([
    20, 20, 20, 20, 20,
  ]);
  expect(requests[1].order_book).toContain("US.O39");
  expect(requests[2].quote).toContain("US.S0");
});

it("keeps what it has when the account can't follow any more", async () => {
  const next = follow(Array.from({ length: 60 }, (_, index) => `US.S${index}`));
  await next();
  void next();
  await pass(0);
  sockets[0].signsIn();
  sockets[0].says({ ret_code: 0 });
  sockets[0].says({ ret_code: -12 });
  expect(sockets[0].sent).toHaveLength(3);
  expect(sockets[0].closed).toBe(false);
});

it("gives an option's bid and ask as they change, and says when nobody is offering", async () => {
  answer = () => [{ ...share("US.O", 2), option_implied_volatility: 20 }];
  const next = follow([], ["US.O"]);
  await next();
  const coming = next();
  await pass(0);
  sockets[0].signsIn();
  const book = (bid_list: object[], ask_list: object[]) =>
    sockets[0].says({
      type: "ORDER_BOOK",
      symbol: "US.O",
      data: { data_time_ms: NOW, bid_list, ask_list },
    });
  book([{ price: 2.2 }], [{ price: "2.4" }]);
  expect((await coming)!["US.O"]).toMatchObject({ bid_price: 2.2, ask_price: 2.4 });
  const later = next();
  book([], [{ price: 2.5 }]);
  await pass(0.2);
  expect((await later)!["US.O"]).toMatchObject({ bid_price: null, ask_price: 2.5 });
});

it("drops a price moomoo no longer has", async () => {
  const next = follow(["US.QQQ"]);
  await next();
  const coming = next();
  answer = () => [];
  await pass(3);
  expect(await coming).toEqual({ "US.QQQ": undefined });
});

describe("coins", () => {
  it("have their own names, apart from the funds called BTC and ETH", () => {
    expect(["BTC-USD", "BTC", "BRK.B"].map(codeOf)).toEqual(["CC.BTCUSD", "US.BTC", "US.BRK.B"]);
  });

  it("only use the close that's pushed, because the other can be another day's", async () => {
    answer = () => [share("CC.BTCUSD", 101)];
    const next = follow(["CC.BTCUSD"]);
    const close = async (news: ReturnType<typeof next>) =>
      quoteOf("BTC-USD", (await news)!["CC.BTCUSD"]).before;
    expect(await close(next())).toBeNull();
    const coming = next();
    await pass(0);
    sockets[0].signsIn();
    sockets[0].says(price("CC.BTCUSD", 102, NOW + 50, { prev_close_price: 90 }));
    expect(await close(coming)).toBe(90);
    const later = next();
    answer = () => [share("CC.BTCUSD", 103, NOW + 3000)];
    await pass(3.2);
    expect(await close(later)).toBe(90);
  });

  it("use one price all day and night", () => {
    // Midnight in New York, when a share would use its overnight price
    const found = { ...share("CC.BTCUSD", 90_000, Date.UTC(2026, 0, 10, 5)), overnight_price: 1 };
    expect(quoteOf("BTC-USD", found)).toMatchObject({ last: 90_000, before: 100 });
  });
});
