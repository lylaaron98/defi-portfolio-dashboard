import { fairValue, positionOf, toTick } from "../lib/futures";

it("matches the exchange's own fair value example", () => {
  // cmegroup.com/trading/equity-index/fairvalue.html
  const terms = { level: 1146, rate: 0.057, days: 78, dividends: 3.47 };
  expect(fairValue(terms).value).toBeCloseTo(1156.68, 2);
});

it("is worth the index on the last day", () => {
  expect(fairValue({ level: 1146, rate: 0.057, days: 0, dividends: 0 }).value).toBe(1146);
});

it("rounds a price to the nearest quarter point", () => {
  expect(toTick(100.13)).toBe(100.25);
  expect(toTick(100.12)).toBe(100);
});

// SYNTHETIC: a made-up account with two contracts at $5 a point
const HELD = {
  side: "buy",
  count: 2,
  price: 1000,
  perPoint: 5,
  money: 2000,
  deposit: { open: 440, keep: 400 },
} as const;

it("gains and loses on the full amount, not the deposit", () => {
  const { controls, toOpen, moneyAt } = positionOf(HELD);
  expect(controls).toBe(10_000);
  expect(toOpen).toBe(880);
  expect(moneyAt(1010)).toBe(2100);
  expect(moneyAt(990)).toBe(1900);
  expect(moneyAt(700)).toBe(-1000);
});

it.each([
  ["buy", 880, 800],
  ["sell", 1120, 1200],
] as const)("finds where a %s runs short of money", (side, asks, empty) => {
  const { asksAt, emptyAt, moneyAt } = positionOf({ ...HELD, side });
  expect([asksAt, emptyAt]).toEqual([asks, empty]);
  expect(moneyAt(asks)).toBe(800);
  expect(moneyAt(empty)).toBe(0);
});

it("says when a price can't fall far enough, and when there's nothing to open", () => {
  expect(positionOf({ ...HELD, money: 50_000 }).emptyAt).toBeNull();
  expect(positionOf({ ...HELD, count: 0 })).toMatchObject({ asksAt: null, canOpen: false });
  expect(positionOf({ ...HELD, money: 879 }).canOpen).toBe(false);
  expect(positionOf({ ...HELD, money: 880 }).canOpen).toBe(true);
});
