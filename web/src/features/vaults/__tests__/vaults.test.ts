import { growth } from "../lib/vaults";

it("adds the yearly rate once a year has passed", () => {
  const values = growth(1000, 10, 24);
  expect(values).toHaveLength(25);
  expect([values[0], values[12], values[24]]).toEqual([1000, 1100, 1210]);
});
