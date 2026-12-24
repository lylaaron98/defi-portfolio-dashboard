import { priceOption, worthAtExpiry } from "../lib/pricing";

// A textbook example: Hull, "Options, Futures, and Other Derivatives", a six-month option
const HULL = { share: 42, strike: 40, days: 182.5, volatility: 0.2, rate: 0.1 };

it("matches a textbook example", () => {
  expect(priceOption({ kind: "call", ...HULL }).value).toBeCloseTo(4.76, 2);
  expect(priceOption({ kind: "put", ...HULL }).value).toBeCloseTo(0.81, 2);
});

it.each(["call", "put"] as const)(
  "gives a %s Greeks that match small changes in its price",
  (kind) => {
    const value = (change: Partial<typeof HULL>) => priceOption({ kind, ...HULL, ...change }).value;
    const greeks = priceOption({ kind, ...HULL });
    expect(greeks.delta).toBeCloseTo((value({ share: 42.05 }) - value({ share: 41.95 })) / 0.1, 3);
    expect(greeks.gamma).toBeCloseTo(
      (value({ share: 42.5 }) - 2 * value({}) + value({ share: 41.5 })) / 0.25,
      3,
    );
    expect(greeks.theta).toBeCloseTo(value({ days: 182 }) - value({ days: 183 }), 3);
    expect(greeks.vega).toBeCloseTo(value({ volatility: 0.205 }) - value({ volatility: 0.195 }), 3);
  },
);

it("is worth only what it pays once it expires", () => {
  expect(worthAtExpiry("call", 105, 100)).toBe(5);
  expect(worthAtExpiry("put", 105, 100)).toBe(0);
  expect(priceOption({ kind: "put", ...HULL, share: 30, days: 0 }).value).toBe(10);
});
