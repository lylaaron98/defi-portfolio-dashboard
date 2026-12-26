// SYNTHETIC: every price here is made up
import { type SharePrices, withLive } from "../lib/share-prices";

const found: SharePrices = {
  source: "moomoo",
  prices: { QQQ: { now: 100, at: 1000, before: 99 }, SPY: { now: 200, at: 1000, before: 199 } },
};
const quote = (last: number | null, lastAt: number) => ({
  quote: { symbol: "QQQ", last, lastAt, bid: null, ask: null, before: 98 },
});

it("takes a newer live price, and keeps the one it came with otherwise", () => {
  expect(withLive(found, { QQQ: quote(101, 1001) }).prices).toEqual({
    QQQ: { now: 101, at: 1001, before: 98 },
    SPY: found.prices.SPY,
  });
  expect(withLive(found, { QQQ: quote(90, 999) })).toEqual(found);
  expect(withLive(found, { QQQ: quote(null, 1001) })).toEqual(found);
});
