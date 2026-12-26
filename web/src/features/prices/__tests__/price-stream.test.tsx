// SYNTHETIC: every price here is made up
import { useSentChain } from "@/features/options/hooks/use-sent-chain";
import type { LiveChain } from "@/features/options/lib/types";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { useAskedPrices } from "../hooks/use-asked-prices";

// 8 January 2026, 10:00 in New York
const NOW = Date.UTC(2026, 0, 8, 15);
let streams: FakeStream[];
let asked: number;
let last: number;
let traded: { last: number; lastAt: number };
let hidden: boolean;

class FakeStream extends EventTarget {
  closed = false;
  symbols: string[];
  contracts: string[];
  constructor(address: string) {
    super();
    const { searchParams } = new URL(address, "http://localhost");
    this.symbols = searchParams.get("symbols")!.split(",");
    this.contracts = searchParams.get("contracts")?.split(",") ?? [];
    streams.push(this);
  }
  close = () => {
    this.closed = true;
  };
  says = (event: string, content: object = {}) =>
    act(() => {
      this.dispatchEvent(new MessageEvent(event, { data: JSON.stringify(content) }));
    });
  sends = (prices: Record<string, number>, contracts: object[] = []) =>
    this.says("news", {
      quotes: Object.entries(prices).map(([symbol, price]) => quote(symbol, price)),
      contracts,
    });
}
const quote = (symbol: string, price: number) => ({
  symbol,
  last: price,
  lastAt: Date.now() / 1000,
  bid: null,
  ask: null,
});
const open = () => streams.filter(({ closed }) => !closed);
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const quiet = async (seconds: number) => {
  for (let count = 0; count < seconds / 5; count++) {
    await pass(5);
    open().forEach((each) => each.says("quiet"));
  }
};
const look = (away: boolean) => {
  hidden = away;
  fireEvent(document, new Event("visibilitychange"));
};
const follow = (symbols: string) =>
  renderHook(({ names }) => useAskedPrices(true, names), { initialProps: { names: symbols } });
type Followed = ReturnType<typeof follow>["result"];
const priceOf = ({ current }: Followed, symbol: string) => current.live.prices[symbol]?.quote.last;

let clock = NOW;
beforeEach(() => {
  streams = [];
  asked = 0;
  last = 100;
  traded = { last, lastAt: 1 };
  hidden = false;
  // Each test starts long after the last one, so nothing one of them lost matters to the next
  clock += 3_600_000;
  vi.useFakeTimers({ now: clock });
  vi.stubGlobal("EventSource", FakeStream);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.stubGlobal("fetch", async (address: string) => {
    asked++;
    const names = new URL(address, "http://localhost").searchParams.get("symbols")!.split(",");
    // A price keeps its time until it changes
    if (last !== traded.last) traded = { last, lastAt: Date.now() / 1000 };
    return Response.json({ quotes: names.map((name) => ({ ...quote(name, last), ...traded })) });
  });
  fireEvent.pointerDown(document.body);
});
afterEach(async () => {
  // It hangs up a moment after the last one leaves
  await pass(0.1);
  expect(open()).toHaveLength(0);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("shows a price as soon as it's sent, and asks for nothing", async () => {
  const { result, unmount } = follow("QQQ,SPY");
  await pass(0.1);
  streams[0].sends({ QQQ: 101, SPY: 201 });
  expect(result.current.live).toMatchObject({ status: "live", moving: true });
  streams[0].sends({ QQQ: 102 });
  expect(priceOf(result, "QQQ")).toBe(102);
  expect(priceOf(result, "SPY")).toBe(201);
  await quiet(60);
  expect(asked).toBe(0);
  unmount();
  await pass(0.1);
  expect(open()).toHaveLength(0);
});

it("shares one connection, and opens another only for a price it doesn't have", async () => {
  const bar = follow("QQQ,SPY,AAPL");
  const page = follow("QQQ,MSFT");
  await pass(0.1);
  expect(streams).toHaveLength(1);
  // The page's own come first, because only so many are pushed
  expect(streams[0].symbols).toEqual(["QQQ", "MSFT", "SPY", "AAPL"]);
  streams[0].sends({ QQQ: 101, SPY: 201, AAPL: 301, MSFT: 401 });
  expect(priceOf(page.result, "SPY")).toBeUndefined();
  page.rerender({ names: "QQQ,SPY" });
  await pass(0.1);
  expect(streams).toHaveLength(1);
  expect(priceOf(page.result, "SPY")).toBe(201);
  page.rerender({ names: "QQQ,NVDA" });
  await pass(0.1);
  expect(streams).toHaveLength(2);
  // The old one carries on until the new one has prices
  streams[0].sends({ QQQ: 102 });
  expect(priceOf(bar.result, "QQQ")).toBe(102);
  streams[1].sends({ QQQ: 103, SPY: 201, AAPL: 301, NVDA: 501 });
  expect(open()).toEqual([streams[1]]);
  expect(priceOf(page.result, "NVDA")).toBe(501);
  bar.unmount();
  page.unmount();
  await pass(0.1);
  expect(open()).toHaveLength(0);
});

it("moves to a new connection before the old one ends", async () => {
  const { result, unmount } = follow("QQQ");
  await pass(0.1);
  streams[0].sends({ QQQ: 101 });
  streams[0].says("renew");
  expect(open()).toHaveLength(2);
  streams[0].sends({ QQQ: 102 });
  expect(priceOf(result, "QQQ")).toBe(102);
  streams[1].sends({ QQQ: 103 });
  expect(open()).toEqual([streams[1]]);
  expect(result.current.live.status).toBe("live");
  expect(asked).toBe(0);
  unmount();
});

it("never goes back to an older price, from a new connection or from asking", async () => {
  const { result, unmount } = follow("BTC-USD");
  const coin = () => result.current.live.prices["BTC-USD"]?.quote;
  const sends = (stream: FakeStream, more: object) =>
    stream.says("news", { quotes: [{ ...quote("BTC-USD", 100), ...more }], contracts: [] });
  await pass(0.1);
  sends(streams[0], { last: 101, before: 90 });
  streams[0].says("renew");
  sends(streams[1], { last: 95, lastAt: Date.now() / 1000 - 200, before: null });
  expect(open()).toEqual([streams[1]]);
  expect(coin()).toMatchObject({ last: 101, before: 90 });
  await pass(1);
  // The close isn't pushed yet, so the one it has stays
  sends(streams[1], { last: 102, before: null });
  expect(coin()).toMatchObject({ last: 102, before: 90 });
  streams[1].says("error");
  await pass(0.1);
  expect(asked).toBe(1);
  expect(coin()).toMatchObject({ last: 102, before: 90 });
  unmount();
});

it.each<[string, (stream: FakeStream) => unknown]>([
  ["the connection fails", (stream) => stream.says("error")],
  ["it goes silent", () => pass(17)],
])("asks every few seconds when %s, then tries again", async (_, happen) => {
  const { result, unmount } = follow("QQQ");
  await pass(0.1);
  await happen(streams[0]);
  await pass(0.1);
  expect(open()).toHaveLength(0);
  expect(asked).toBe(1);
  expect(priceOf(result, "QQQ")).toBe(100);
  last = 105;
  await pass(3);
  expect(priceOf(result, "QQQ")).toBe(105);
  expect(streams).toHaveLength(1);
  await pass(58);
  last = 106;
  await pass(3.1);
  expect(open()).toHaveLength(1);
  const before = asked;
  open()[0].sends({ QQQ: 107 });
  await pass(10);
  expect(asked).toBe(before);
  expect(priceOf(result, "QQQ")).toBe(107);
  unmount();
});

it("removes every price and says why when the source refuses", async () => {
  const { result, unmount } = follow("QQQ");
  await pass(0.1);
  streams[0].sends({ QQQ: 101 });
  streams[0].says("stopped", { problem: "Your sign-in has ended." });
  expect(result.current.live).toEqual({
    status: "stopped",
    problem: "Your sign-in has ended.",
    prices: {},
  });
  await pass(60);
  expect(asked).toBe(0);
  act(() => result.current.tryAgain());
  await pass(0.1);
  open()[0].sends({ QQQ: 102 });
  expect(priceOf(result, "QQQ")).toBe(102);
  unmount();
});

it("holds no connection once nothing has changed for five minutes, until something does", async () => {
  const { result, unmount } = follow("QQQ");
  await pass(0.1);
  streams[0].sends({ QQQ: 100 });
  await quiet(310);
  expect(result.current.live).toMatchObject({ status: "live", moving: false });
  expect(open()).toHaveLength(0);
  const before = asked;
  await pass(60);
  expect(asked - before).toBeLessThanOrEqual(2);
  last = 101;
  await pass(31);
  expect(priceOf(result, "QQQ")).toBe(101);
  expect(open()).toHaveLength(1);
  unmount();
});

it("holds no connection for someone who has left the page open and gone", async () => {
  const { unmount } = follow("QQQ");
  await pass(0.1);
  const busy = async (minutes: number) => {
    for (let count = 0; count < minutes * 12; count++) {
      await pass(5);
      open().forEach((each) => each.sends({ QQQ: count + 1 }));
      open().forEach((each) => each.says("quiet"));
      last = count + 1000;
    }
  };
  await busy(25);
  expect(open()).toHaveLength(1);
  fireEvent.keyDown(document.body, { key: "a" });
  await busy(25);
  expect(open()).toHaveLength(1);
  await busy(10);
  expect(open()).toHaveLength(0);
  fireEvent.pointerMove(document.body);
  await busy(1);
  expect(open()).toHaveLength(1);
  unmount();
});

it("hangs up while the page is out of sight, and never shows the old price as new", async () => {
  const { result, unmount } = follow("QQQ");
  await pass(0.1);
  streams[0].sends({ QQQ: 101 });
  look(true);
  await pass(20);
  expect(open()).toHaveLength(0);
  expect(asked).toBe(0);
  look(false);
  expect(result.current.live.status).toBe("starting");
  expect(priceOf(result, "QQQ")).toBeNull();
  await pass(0.1);
  open()[0].sends({ QQQ: 102 });
  expect(priceOf(result, "QQQ")).toBe(102);
  unmount();
});

it("moves an option's bid and ask, and the share's price, as they're sent", async () => {
  const contract = { id: "US.QQQA", kind: "call", strike: 100, volume: 1, open: 9 } as const;
  const chain: LiveChain = {
    source: "moomoo",
    symbol: "QQQ",
    share: 100,
    at: 1,
    rate: 0.04,
    expiries: [{ date: "2026-01-16", days: 8 }],
    expiry: {
      date: "2026-01-16",
      days: 8,
      contracts: [{ ...contract, bid: 2, ask: 2.1, volatility: 0.2 }],
    },
  };
  const { result, unmount } = renderHook(() => useSentChain(chain, true));
  await pass(0.1);
  expect(streams[0].contracts).toEqual(["US.QQQA"]);
  expect(result.current).toEqual({ chain, live: false });
  const price = { id: "US.QQQA", bid: 2.5, ask: 2.6, volatility: 0.21, volume: 4, open: 9 };
  streams[0].sends({ QQQ: 101 }, [price]);
  await pass(0.3);
  expect(result.current.live).toBe(true);
  expect(result.current.chain).toMatchObject({ share: 101, symbol: "QQQ" });
  expect(result.current.chain?.expiry.contracts).toEqual([{ ...contract, ...price }]);
  streams[0].says("error");
  expect(result.current).toEqual({ chain, live: false });
  unmount();
});
