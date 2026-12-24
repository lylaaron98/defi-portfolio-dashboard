import { describe, expect, it } from "vitest";
import { apart } from "../line-chart";

describe("names beside a chart's levels", () => {
  it("keeps close names apart and leaves the others where they are", () => {
    const names = [
      { name: "low", top: 61 },
      { name: "high", top: 10 },
      { name: "close", top: 60 },
    ];
    expect(apart(names, 6)).toEqual([
      { name: "high", top: 10 },
      { name: "close", top: 60 },
      { name: "low", top: 66 },
    ]);
  });
});
