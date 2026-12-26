// SYNTHETIC: every price here is made up
import { follow, sharedQuotes } from "../lib/shared-quotes";

const asked: string[] = [];
let fails = false;
const leave: (() => void)[] = [];
beforeEach(() => {
  asked.length = 0;
  fails = false;
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async (url: string) => {
    const symbols = url.split("symbols=")[1];
    asked.push(symbols);
    if (fails) return Response.json({ problem: "Made-up failure." }, { status: 503 });
    return Response.json({
      quotes: symbols
        .split(",")
        .map((symbol) => ({ symbol, last: 100, lastAt: 1, bid: null, ask: null })),
    });
  });
});
afterEach(() => {
  leave.splice(0).forEach((each) => each());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const symbolsOf = async (symbols: string[]) =>
  (await sharedQuotes(symbols)).map(({ symbol }) => symbol);

it("asks once for everything that's followed, and gives each its own", async () => {
  leave.push(follow(["QQQ", "SPY"]), follow(["AAPL"]));
  expect(await Promise.all([symbolsOf(["QQQ", "SPY"]), symbolsOf(["AAPL"])])).toEqual([
    ["QQQ", "SPY"],
    ["AAPL"],
  ]);
  expect(asked).toEqual(["QQQ,SPY,AAPL"]);
  vi.advanceTimersByTime(3000);
  await symbolsOf(["AAPL"]);
  expect(asked).toHaveLength(2);
});

it("asks again after a failure rather than handing it on", async () => {
  leave.push(follow(["QQQ"]));
  fails = true;
  await expect(sharedQuotes(["QQQ"])).rejects.toThrow("Made-up failure.");
  fails = false;
  expect(await symbolsOf(["QQQ"])).toEqual(["QQQ"]);
});
