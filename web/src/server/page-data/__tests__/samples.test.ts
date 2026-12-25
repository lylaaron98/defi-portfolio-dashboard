// SYNTHETIC: checks that the made-up figures agree with each other across pages
import { CASH } from "@/features/dashboard/lib/sample-wallet";
import { SYMBOLS } from "@/features/prices/lib/chart-data";
import { samplePrices } from "@/features/prices/lib/sample-prices";
import { fairValue, TICK } from "@/features/futures/lib/futures";
import { amountsOf, dayChange, worth } from "@/features/portfolio/lib/holdings";
import { loanAt } from "@/features/loans/lib/loans";
import { backupOf, figuresFrom } from "@/features/own-figures/lib/figures";
import { holdingsFrom } from "@/features/own-figures/lib/own-pages";
import { pageData } from "@/server/page-data";
import { demoStart } from "@/server/page-data/samples/holdings";

const pages = pageData();

it("marks every page's figures as made up", async () => {
  const answers = await Promise.all([
    pages.testRuns(),
    pages.session("QQQ"),
    pages.priceData(),
    pages.options(),
    pages.futures(),
    pages.news(),
    pages.holdings(),
    pages.loans(),
    pages.vaults(),
    pages.pools(),
  ]);
  expect(answers.map(({ source }) => source)).toEqual(Array(10).fill(null));
});

it("gives the same figures every time", async () => {
  expect(await pages.testRuns()).toEqual(await pages.testRuns());
  expect(await pages.pools()).toEqual(await pages.pools());
});

it("ends the portfolio's history at its total, and counts the wallet's own figures", async () => {
  const { holdings, history } = (await pages.holdings()).data;
  const total = amountsOf(holdings);
  expect(history[history.length - 1].amounts).toEqual(total);
  const today = holdings.reduce((sum, holding) => sum + (dayChange(holding) ?? 0), 0);
  expect(history[history.length - 2].amounts.USD).toBeCloseTo(total.USD! - today, 1);
  const coins = holdings.filter(({ id }) => ["cash", "ETH", "BTC", "USDC"].includes(id));
  // The Wallet page's total balance
  expect(amountsOf(coins).USD).toBe(Number((CASH + 22056.33).toFixed(2)));
});

it("starts each vault deposit at what was paid, and ends it at what it's worth", async () => {
  for (const { deposit } of (await pages.vaults()).data) {
    if (!deposit) continue;
    expect(deposit.history[0]).toBe(deposit.paid);
    expect(deposit.history[deposit.history.length - 1]).toBe(deposit.worth);
  }
});

it("leaves a token with no known price out of the total, and doesn't call it zero", async () => {
  const { holdings } = (await pages.holdings()).data;
  const unknown = holdings.find(({ price }) => price === null)!;
  expect(worth(unknown)).toBeNull();
  expect(amountsOf(holdings)).toEqual(amountsOf(holdings.filter((each) => each !== unknown)));
});

it.each(SYMBOLS)("replays the same last day of %s that the chart shows", async (symbol) => {
  const { minutes, before } = (await pages.session(symbol)).data;
  const chart = samplePrices(symbol, "1d");
  expect(minutes.map(({ close }) => close)).toEqual(chart.bars.map((bar) => bar[4]));
  expect(before.close).toBe(chart.closes[1].price);
});

it("opens the latest day when asked for one it doesn't have", async () => {
  expect((await pages.session("SPY", "1999-01-01")).data.day).toBe("2026-01-07");
});

it("traces each share trade to the prices of its day", async () => {
  const runs = (await pages.testRuns()).data.filter(({ kind }) => kind === "shares");
  for (const { symbol, trades } of runs) {
    for (const trade of [trades[0], trades[trades.length - 1]]) {
      const { minutes } = (await pages.session(symbol, trade.day)).data;
      expect(minutes[trade.boughtAt - 1].close).toBe(trade.bought);
      expect(minutes[trade.soldAt - 1].close).toBe(trade.sold);
    }
  }
});

it("keeps the final-check dates free of trades", async () => {
  for (const { trades, to, finalCheck } of (await pages.testRuns()).data) {
    expect(to < finalCheck.from).toBe(true);
    expect(trades.every(({ day }) => day <= to)).toBe(true);
  }
});

it("asks more to buy an option than it pays to sell one", async () => {
  const chains = (await pages.options()).data;
  const contracts = chains.flatMap(({ expiries }) => expiries.flatMap((each) => each.contracts));
  expect(contracts.length).toBeGreaterThan(100);
  expect(contracts.every(({ bid, ask }) => ask > bid && bid >= 0)).toBe(true);
});

it("keeps futures close to their fair value, and on the shares the other pages show", async () => {
  const [chains, markets] = [(await pages.options()).data, (await pages.futures()).data];
  for (const { fund, levels, rate, months, deposits, dates } of markets) {
    const level = levels[levels.length - 1];
    const { share } = chains.find(({ symbol }) => symbol === fund)!;
    expect((level / share) % 10).toBeCloseTo(0, 5);
    expect(deposits.mini.open).toBeGreaterThan(deposits.mini.keep);
    for (const { prices, days, dividends } of months) {
      expect(prices).toHaveLength(dates.length);
      expect(prices.every((price) => price % TICK === 0)).toBe(true);
      const { value } = fairValue({ level, rate, days, dividends });
      expect(Math.abs(prices[prices.length - 1] / value - 1)).toBeLessThan(0.001);
    }
  }
});

it("shows a loan's two sides, which come to what the Loans page says is left", async () => {
  const { holdings } = (await pages.holdings()).data;
  for (const loan of (await pages.loans()).data) {
    const sides = holdings.filter(({ id }) => id.startsWith(loan.id));
    const { secured, owed } = loanAt(loan);
    expect(amountsOf(sides).USD).toBeCloseTo(secured - owed, 2);
  }
});

it("builds the demo around genuine share prices when it's given some", async () => {
  const at = Date.now() / 1000;
  const shares = {
    source: "made-up",
    prices: { QQQ: { now: 612.3, at, before: 600 }, SPY: { now: 690, at, before: null } },
  };
  const { holdings, history } = (await pages.holdings(shares)).data;
  const priceOf = (id: string) => holdings.find((each) => each.id === id)!;
  expect(priceOf("QQQ")).toMatchObject({ price: 612.3, change: (612.3 / 600 - 1) * 100 });
  expect(priceOf("SPY")).toMatchObject({ price: 690, change: null });
  // Near the money at the genuine price, not at the sample's
  expect(priceOf("option").name).toBe("QQQ 615 call");
  expect(priceOf("option").price).toBeGreaterThan(5);
  const last = history[history.length - 1];
  expect(last).toEqual({
    day: new Date().toISOString().slice(0, 10),
    amounts: amountsOf(holdings),
  });
});

it("starts the demo with figures its own book accepts", async () => {
  const { data } = await pages.holdings();
  const start = demoStart(data);
  expect(figuresFrom(backupOf(start))).toEqual(start);
  expect(amountsOf(holdingsFrom(start.holdings))).toEqual(amountsOf(data.holdings));
});
