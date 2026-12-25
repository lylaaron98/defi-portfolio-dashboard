// SYNTHETIC: every price and fee here is made up
import { sampleOptions } from "@/server/page-data/samples/options";
import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OptionsPage } from "../components/options-page";
import {
  chanceBelow,
  chanceOfProfit,
  type Leg,
  legsOf,
  outcomes,
  profitAtExpiry,
  profitBefore,
  startCost,
  startingStrikes,
  STRATEGIES,
  strikesFor,
  usualRange,
} from "../lib/strategies";
import type { Contract } from "../lib/types";

const leg = (what: Leg["what"], sign: 1 | -1, strike: number, price: number): Leg => ({
  what,
  sign,
  strike,
  price,
  gap: 0.1,
  volatility: 0.2,
});
const strategy = (id: string) => STRATEGIES.find((each) => each.id === id)!;
const round = (values: number[]) => values.map((value) => Number(value.toFixed(4)));

describe("the most it can make and lose", () => {
  it("is capped both ways for a call spread", () => {
    const found = outcomes([leg("call", 1, 100, 3), leg("call", -1, 105, 1)]);
    expect(found).toEqual({ most: 3, least: -2, evens: [102] });
  });

  it("has no limit up for a straddle, and two places to break even", () => {
    const found = outcomes([leg("call", 1, 100, 3), leg("put", 1, 100, 2)]);
    expect(found).toEqual({ most: null, least: -5, evens: [95, 105] });
  });

  it("has no limit down for a call sold alone", () => {
    const found = outcomes([leg("call", -1, 100, 3)]);
    expect(found).toEqual({ most: 3, least: null, evens: [103] });
  });

  it("pays an iron condor at the start and counts the fees", () => {
    const legs = [
      leg("put", 1, 90, 0.5),
      leg("put", -1, 95, 1.5),
      leg("call", -1, 105, 1.5),
      leg("call", 1, 110, 0.5),
    ];
    expect(startCost(legs)).toBe(-2);
    const { most, least, evens } = outcomes(legs, 0.1);
    expect(round([most!, least!, ...evens])).toEqual([1.9, -3.1, 93.1, 106.9]);
  });

  it("can lose the whole share price less what a covered call paid", () => {
    const found = outcomes([leg("share", 1, 0, 100), leg("call", -1, 105, 2)]);
    expect(found).toEqual({ most: 7, least: -98, evens: [98] });
  });
});

it("gives a chance that adds up, and falls with fees", () => {
  const now = { share: 100, days: 30, volatility: 0.2, rate: 0.04 };
  expect(chanceBelow(0, now)).toBe(0);
  // The middle of where it could end is just above today's price with this much interest
  expect(chanceBelow(100, now)).toBeCloseTo(0.4885, 3);
  const bought = [leg("call", 1, 100, 3)];
  const sold = [leg("call", -1, 100, 3)];
  const chance = chanceOfProfit(bought, now);
  expect(chance).toBeCloseTo(1 - chanceBelow(103, now));
  expect(chance + chanceOfProfit(sold, now)).toBeCloseTo(1);
  expect(chanceOfProfit(bought, now, 0.5)).toBeLessThan(chance);
  const move = usualRange(now);
  expect(chanceBelow(100 + move, now) - chanceBelow(100 - move, now)).toBeCloseTo(0.68, 1);
});

describe("every strategy on the sample chain", () => {
  const [chain] = sampleOptions();
  const { contracts, days } = chain.expiries[1];

  it.each(STRATEGIES.map((each) => [each.name, each] as const))("%s", (_, each) => {
    const offered = strikesFor(each, contracts);
    const strikes = startingStrikes(each, offered, chain.share)!;
    expect(strikes).toHaveLength(each.strikes.length);
    expect([...new Set(strikes)].sort((a, b) => a - b)).toEqual(strikes);
    const found = legsOf(each, strikes, contracts, chain.share)!;
    if (!("legs" in found)) throw new Error("A sample has no price");
    for (const { what, sign, strike, price } of found.legs) {
      if (what === "share") continue;
      const listed = contracts.find((one) => one.kind === what && one.strike === strike)!;
      expect(price).toBe(sign > 0 ? listed.ask : listed.bid);
    }
    // The limits hold wherever it ends, and it's worth nothing extra at each break-even
    const { most, least, evens } = outcomes(found.legs);
    for (let share = 0; share < chain.share * 3; share += 0.5) {
      const profit = profitAtExpiry(found.legs, share);
      if (most !== null) expect(profit).toBeLessThanOrEqual(most + 1e-6);
      if (least !== null) expect(profit).toBeGreaterThanOrEqual(least - 1e-6);
    }
    for (const share of evens) expect(profitAtExpiry(found.legs, share)).toBeCloseTo(0);
    // Straight after buying, the gap is all that's been lost
    expect(profitBefore(found.legs, chain.share, days, chain.rate)).toBeLessThan(0);
  });

  it("starts in order with few strikes, and not at all with too few", () => {
    const condor = strategy("iron-condor");
    expect(startingStrikes(condor, [1, 2, 3, 4], 4)).toEqual([1, 2, 3, 4]);
    expect(startingStrikes(condor, [1, 2, 3, 4], 1)).toEqual([1, 2, 3, 4]);
    expect(startingStrikes(condor, [1, 2, 3], 2)).toBeNull();
  });

  it("names the option nobody is offering", () => {
    const none = contracts.map((each): Contract => ({ ...each, bid: null }));
    const found = legsOf(strategy("call-spread"), [110, 111], none, chain.share);
    expect(found).toMatchObject({ side: "sell", missing: { strike: 111, kind: "call" } });
  });
});

describe("the tabs on Options", () => {
  const user = userEvent.setup();
  const open = () => {
    localStorage.clear();
    render(<OptionsPage chains={sampleOptions()} source={null} />, { wrapper: MantineProvider });
  };
  const tab = (name: string) => user.click(screen.getByRole("link", { name }));

  it("keeps what was picked when you leave a tab and return", async () => {
    open();
    await tab("Strategies");
    expect(window.location.search).toBe("?tab=strategies");
    await user.click(screen.getByRole("radio", { name: "Straddle" }));
    expect(screen.getByText("No limit")).toBeVisible();
    await tab("Volatility");
    expect(screen.getByRole("table", { name: /usual move by expiry/ })).toBeVisible();
    await tab("Strategies");
    expect(screen.getByRole("radio", { name: "Straddle" })).toBeChecked();
  });

  it("opens on the tab in the address", () => {
    window.history.replaceState(null, "", "/dashboard/options?tab=cost");
    open();
    expect(screen.getByRole("region", { name: "Check any option" })).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("falls back to the first tab", () => {
    window.history.replaceState(null, "", "/dashboard/options?tab=nothing");
    open();
    expect(screen.getByRole("link", { name: "Chain" })).toHaveAttribute("aria-current", "page");
  });

  it("asks for strikes in order", async () => {
    open();
    await tab("Strategies");
    await user.click(screen.getByRole("combobox", { name: "Sell a call at" }));
    const list = screen.getByRole("listbox", { name: "Sell a call at", hidden: true });
    await user.click(within(list).getByRole("option", { name: "$105.00", hidden: true }));
    expect(screen.getByRole("alert")).toHaveTextContent("Each strike has to be higher");
    expect(screen.queryByRole("heading", { name: /^Call spread until/ })).not.toBeInTheDocument();
  });
});
