// SYNTHETIC: made-up minutes, worked out by hand
import { minuteEnd, openingRange, volumeByPrice, vwap } from "../lib/levels";
import { practiceDays, SHARES, standing } from "../lib/practice";
import type { Minute } from "../lib/types";

const minute = (price: number, volume = 100): Minute => ({
  open: price,
  high: price,
  low: price,
  close: price,
  volume,
});
const DAY = Array.from({ length: 60 }, (_, index) => minute(100 + index / 10));

it("weights the average price by volume", () => {
  expect(vwap([minute(10, 100), minute(20, 300)])).toEqual([10, 17.5]);
});

it("never changes an earlier average when a later price changes", () => {
  const changed = [...DAY.slice(0, 40), ...DAY.slice(40).map(() => minute(500))];
  expect(vwap(changed).slice(0, 40)).toEqual(vwap(DAY).slice(0, 40));
});

it("doesn't know the opening range until it ends", () => {
  expect(openingRange(DAY.slice(0, 29))).toBeNull();
  expect(openingRange(DAY.slice(0, 30))).toEqual({ low: 100, high: 102.9 });
  expect(openingRange(DAY)).toEqual({ low: 100, high: 102.9 });
});

it("puts all the volume at some price", () => {
  const volumes = volumeByPrice(DAY).map(({ volume }) => volume);
  expect(volumes.reduce((sum, volume) => sum + volume, 0)).toBe(6000);
  expect(volumeByPrice([minute(5)])[0].volume).toBe(100);
});

it("names a minute by when it ends", () => {
  expect([minuteEnd(0), minuteEnd(389)]).toEqual(["09:31", "16:00"]);
});

it("fills an order at the next minute's opening price, not one already seen", () => {
  const orders = [{ seen: 10, side: "buy" as const }];
  expect(standing(orders, DAY, 10)).toMatchObject({ fills: [], holding: 0, waiting: true });
  const later = standing(orders, DAY, 11);
  expect(later.fills).toEqual([{ side: "buy", index: 11, price: 101.11 }]);
  expect(later.holding).toBe(SHARES);
});

it("takes the gap and fees off a finished practice trade", () => {
  const orders = [
    { seen: 10, side: "buy" as const },
    { seen: 20, side: "sell" as const },
  ];
  // Bought at 101.11, sold at 102.09, and two $1 fees
  expect(standing(orders, DAY, 59)).toMatchObject({ holding: 0, result: 96 });
});

it("adds kept trades up by day and share, newest first", () => {
  const trade = (day: string, name: string, sold: number) => ({
    id: `${day} ${name} ${sold}`,
    day,
    boughtAt: 1,
    soldAt: 2,
    name,
    bought: 10,
    sold,
    shares: 100,
    gapCost: { narrow: 0, wide: 0 },
    fees: 2,
  });
  const kept = [trade("2026-01-05", "QQQ", 11), trade("2026-01-05", "QQQ", 9.5)];
  expect(practiceDays([...kept, trade("2026-01-06", "SPY", 10)])).toEqual([
    { day: "2026-01-06", name: "SPY", trades: 1, won: 0, result: -2 },
    { day: "2026-01-05", name: "QQQ", trades: 2, won: 1, result: 46 },
  ]);
});
