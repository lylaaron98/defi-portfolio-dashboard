// SYNTHETIC: a made-up pool with round numbers
import { impermanentLoss, NETWORK, type Pool, position, swap, yearlyFees } from "../lib/pools";

const POOL: Pool = {
  id: "test",
  tokens: ["AAA", "USDC"],
  fee: 0.3,
  exchange: "Test",
  days: [{ day: "2026-01-07", price: 100, volume: 100_000, size: 2_000_000, dollars: [100, 1] }],
  position: null,
};

it("matches Uniswap's own impermanent loss examples", () => {
  // https://developers.uniswap.org/docs/protocols/v2/concepts/understanding-returns
  expect(impermanentLoss(25)).toBeCloseTo(-0.6, 1);
  expect(impermanentLoss(100)).toBeCloseTo(-5.7, 1);
  expect(impermanentLoss(300)).toBeCloseTo(-20, 1);
  expect(impermanentLoss(0)).toBe(0);
  // Halving loses as much as doubling
  expect(impermanentLoss(-50)).toBeCloseTo(impermanentLoss(100), 10);
});

it("adds up a position from holding, fees, loss and costs", () => {
  expect(yearlyFees(POOL)).toBeCloseTo(5.475, 6);
  const result = position(POOL, { deposit: 1000, change: 100, days: 365, network: "high" });
  expect(result.holding).toBe(1500);
  // Two tokens of equal value, one doubled: 1000 times the square root of 2
  expect(result.holding + result.loss).toBeCloseTo(1414.21, 2);
  expect(result.fees).toBeCloseTo(54.75, 6);
  expect(result.worth).toBeCloseTo(1414.21 + 54.75 - 2 * NETWORK.high, 2);
  expect(result.against).toBeCloseTo(result.worth - result.holding, 6);
});

it("gives less than the fair price, and less again for a bigger trade", () => {
  // 10,000 AAA beside 1,000,000 USDC. 10 AAA, less 0.3%, moves it a little
  const small = swap(POOL, "AAA", 10);
  expect(small.got).toBeCloseTo((1_000_000 * 9.97) / 10_009.97, 6);
  expect(small.poolFee).toBeCloseTo(3, 6);
  expect(small.got + small.poolFee + small.slip).toBeCloseTo(1000, 6);
  expect(swap(POOL, "AAA", 1000).impact).toBeGreaterThan(small.impact * 50);
});

it("swaps the other way, and copes with nothing", () => {
  expect(swap(POOL, "USDC", 1000).got).toBeCloseTo((10_000 * 997) / 1_000_997, 6);
  expect(swap(POOL, "AAA", 0)).toEqual({ got: 0, poolFee: 0, slip: 0, impact: 0 });
});
