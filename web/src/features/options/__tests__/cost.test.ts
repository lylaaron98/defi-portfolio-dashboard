// SYNTHETIC: every price and fee here is made up
import { breakEvens, looksOld, type Quote, roundTrip } from "../lib/cost";
import { type Fees, NO_FEES, orderFee } from "../lib/fees";
import { priceOption, shareFor, volatilityFrom } from "../lib/pricing";

const FEES: Fees = {
  commission: 0.5,
  commissionLeast: 2,
  platform: 0.25,
  platformLeast: 1,
  other: 0.04,
  tax: 10,
};
const CALL: Quote = {
  kind: "call",
  share: 100,
  strike: 100,
  days: 30,
  rate: 0.04,
  bid: 2.4,
  ask: 2.6,
};
const PUT: Quote = { ...CALL, kind: "put" };

describe("fees", () => {
  it("charges the least for a small order and by contract for a large one", () => {
    // (2 + 1) × 1.1 + 0.04
    expect(orderFee(FEES, 1)).toBe(3.34);
    // (5 + 2.5) × 1.1 + 0.4
    expect(orderFee(FEES, 10)).toBe(8.65);
    expect(orderFee(FEES, 0)).toBe(0);
  });

  it("rounds part of a cent up, but not a whole one", () => {
    expect(orderFee({ ...NO_FEES, other: 0.011 }, 1)).toBe(0.02);
    expect(orderFee({ ...NO_FEES, commission: 1, tax: 10 }, 3)).toBe(3.3);
  });
});

describe("buying and selling straight away", () => {
  it("loses the gap and both orders' fees", () => {
    const cost = roundTrip(CALL, 1, FEES);
    expect(cost).toMatchObject({ paid: 260, gap: 20, fee: 3.34, total: 26.68 });
    expect(cost.percent).toBeCloseTo(10.26, 2);
  });

  it("counts only the gap until fees are added", () => {
    expect(roundTrip(CALL, 3, null)).toMatchObject({ paid: 780, gap: 60, fee: 0, total: 60 });
  });
});

describe("what a price says", () => {
  it.each(["call", "put"] as const)("finds the movement and share price behind a %s", (kind) => {
    const terms = { kind, share: 103, strike: 100, days: 45, rate: 0.04 };
    const { value } = priceOption({ ...terms, volatility: 0.27 });
    expect(volatilityFrom(value, terms)).toBeCloseTo(0.27, 5);
    expect(shareFor(value, { ...terms, volatility: 0.27 })).toBeCloseTo(103, 4);
  });

  it("says when nothing fits", () => {
    expect(volatilityFrom(4.9, { ...CALL, share: 105 })).toBeNull();
    expect(volatilityFrom(2, { ...CALL, days: 0 })).toBeNull();
    expect(shareFor(101, { ...PUT, volatility: 0.2 })).toBeNull();
  });
});

describe("breaking even", () => {
  it.each([CALL, PUT])("gets back exactly what a $kind cost, on every day shown", (quote) => {
    const { evens } = breakEvens(quote, 2, FEES);
    expect(evens.map(({ after }) => after)).toEqual([0, 15, 30]);
    const { kind, strike, days, rate, bid, ask } = quote;
    const volatility = volatilityFrom((bid + ask) / 2, quote)!;
    const fee = orderFee(FEES, 2);
    for (const { after, share } of evens) {
      const { value } = priceOption({
        kind,
        share: share!,
        strike,
        days: days - after,
        volatility,
        rate,
      });
      const sold = value - (after === days ? 0 : (ask - bid) / 2);
      expect(sold * 200 - fee).toBeCloseTo(ask * 200 + fee, 3);
    }
  });

  it("needs a bigger move the longer it takes", () => {
    const calls = breakEvens(CALL, 1, FEES).evens.map(({ share }) => share!);
    expect(calls[0]).toBeGreaterThan(100);
    expect(calls).toEqual([...calls].sort((a, b) => a - b));
    // 100 + 2.6 + two fees of 3.34 over 100 shares
    expect(calls[2]).toBeCloseTo(102.6668, 6);
    const puts = breakEvens(PUT, 1, FEES).evens.map(({ share }) => share!);
    expect(puts[0]).toBeLessThan(100);
    expect(puts[2]).toBeCloseTo(97.3332, 6);
  });

  it("only gives the last day when the price can't be explained or it ends today", () => {
    expect(breakEvens({ ...CALL, days: 0 }, 1, null).evens).toEqual([{ after: 0, share: 102.6 }]);
    const old = { ...CALL, share: 110 };
    expect(breakEvens(old, 1, null)).toEqual({
      evens: [{ after: 30, share: 102.6 }],
      usualMove: null,
    });
    expect(looksOld(old)).toBe(true);
    expect(looksOld(CALL)).toBe(false);
  });

  it("says when a put could never pay enough", () => {
    const { evens } = breakEvens({ ...PUT, strike: 1, share: 1, bid: 0.9, ask: 1.2 }, 1, FEES);
    expect(evens[evens.length - 1].share).toBeNull();
  });
});
