// SYNTHETIC: a made-up loan with round numbers
import { type Loan, loanAt, roomToFall } from "../lib/loans";

const LOAN: Loan = {
  id: "test",
  market: "Test",
  security: { token: "AAA", amount: 10, price: 100, rate: 1 },
  debt: { token: "USDC", amount: 400, price: 1, rate: 5 },
  limit: 0.8,
};

it("works out a loan's health and its limit", () => {
  expect(loanAt(LOAN)).toEqual({ secured: 1000, owed: 400, health: 2, soldAt: 50, yearlyCost: 10 });
  expect(roomToFall(LOAN)).toBe(50);
});

it("reaches its limit exactly where it says it will", () => {
  expect(loanAt(LOAN, -50).health).toBe(1);
  expect(loanAt(LOAN, -51).health).toBeLessThan(1);
});
