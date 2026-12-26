// SYNTHETIC: every price here is made up
import type { Bar, Quote } from "@/features/prices/lib/chart-data";
import { sampleCandles } from "@/features/prices/lib/sample-prices";
import { strategySignals } from "../lib/check";
import { FOR_NOW, type Monitor } from "../lib/monitors";
import { type Feed, judge, pointsOf } from "../lib/watch";

/** 10:00 in New York on Thursday 8 January 2026. */
const NOW = Date.UTC(2026, 0, 8, 15) / 1000;
const monitor: Monitor = {
  id: crypto.randomUUID(),
  symbol: "QQQ",
  rule: { kind: "price", way: "above", price: 100 },
  warn: false,
  hourly: false,
  on: true,
  mutedUntil: null,
};
const quote = (last: number | null, lastAt = NOW - 2): Quote => ({
  symbol: "QQQ",
  last,
  lastAt,
  bid: null,
  ask: null,
});
const feed = (more: Partial<Feed> = {}): Feed => ({
  now: NOW,
  quote: () => quote(101),
  trail: () => [],
  history: () => undefined,
  ...more,
});
const OK = { phase: "ok" as const, at: NOW - 60 };
const move = { kind: "move", way: "falls", percent: 1, minutes: 30 } as const;
const bar = (at: number, close: number): Bar => [at, close, close, close, close, 1000];

it("alerts when the live price passes the limit", () => {
  const found = judge(monitor, OK, null, feed());
  expect(found).toMatchObject({
    said: "alert",
    state: { show: "alert" },
    standing: { phase: "alert", at: NOW - 2 },
  });
  // The same price again changes nothing
  expect(judge(monitor, found.standing!, NOW - 2, feed())).toEqual({
    said: null,
    standing: undefined,
    state: { show: "alert", reading: expect.anything() },
  });
});

it("follows a muted monitor without saying anything", () => {
  const muted = { ...monitor, mutedUntil: FOR_NOW };
  expect(judge(muted, OK, null, feed())).toEqual({
    said: null,
    state: { show: "muted" },
    standing: { phase: "alert", at: NOW - 2 },
  });
  const over = { ...monitor, mutedUntil: NOW * 1000 - 1 };
  expect(judge(over, OK, null, feed()).said).toBe("alert");
});

it("stays silent within an hour of its last alert when asked to", () => {
  const hourly = { ...monitor, hourly: true };
  const again = judge(hourly, OK, NOW - 1800, feed());
  expect(again.said).toBeNull();
  expect(again.standing?.phase).toBe("alert");
  expect(judge(hourly, OK, NOW - 3700, feed()).said).toBe("alert");
});

it("checks nothing it can't trust", () => {
  const shown = (more: Partial<Feed>, rule: Monitor["rule"] = monitor.rule) => {
    const found = judge({ ...monitor, rule }, OK, null, feed(more));
    expect(found.said).toBeNull();
    expect(found.standing).toBeUndefined();
    return found.state;
  };
  expect(shown({ problem: "Made-up failure." })).toEqual({
    show: "blocked",
    why: "Made-up failure.",
  });
  expect(shown({ quote: () => undefined }).show).toBe("waiting");
  expect(shown({ quote: () => quote(null) }).why).toBe("No live price for QQQ right now.");
  // Trading has stopped, so the last price isn't the price now
  expect(shown({ quote: () => quote(101, NOW - 400) }).why).toMatch(/market may be closed/);
  expect(shown({}, move).show).toBe("waiting");
  const late = { bars: [bar(NOW - 1200, 103)], readAt: NOW - 900 };
  expect(shown({ history: () => late }, move).why).toMatch(/haven’t arrived/);
  expect(shown({ history: () => ({ ...late, problem: "Made-up refusal." }) }, move)).toMatchObject({
    show: "blocked",
    why: "Made-up refusal.",
  });
  expect(judge({ ...monitor, on: false }, OK, null, feed()).state.show).toBe("off");
});

it("measures a move over past prices and the live ones after them", () => {
  const more = {
    history: () => ({ bars: [bar(NOW - 900, 102.5), bar(NOW - 600, 102)], readAt: NOW - 200 }),
    trail: () => [
      { at: NOW - 500, price: 90 },
      { at: NOW - 120, price: 101.9 },
    ],
  };
  // The live price from before the last candle ended is already in it
  expect(pointsOf("QQQ", feed(more)).map(({ price }) => price)).toEqual([102.5, 102, 101.9, 101]);
  expect(judge({ ...monitor, rule: move }, OK, null, feed(more)).said).toBe("alert");
});

it("only knows a level while its session goes on", () => {
  const rule = { kind: "level", way: "above", level: "previous-high" } as const;
  const history = (end: number) => () => ({
    bars: [bar(NOW - 86_400 - 1800, 99), bar(NOW - 1800, 99), bar(end - 300, 99)],
    readAt: NOW - 100,
  });
  const found = judge({ ...monitor, rule }, OK, null, feed({ history: history(NOW) }));
  expect(found.said).toBe("alert");
  expect(found.state.reading?.limit).toBe(99);
  const old = () => ({ bars: [bar(NOW - 86_400 - 1800, 99)], readAt: NOW - 100 });
  expect(judge({ ...monitor, rule }, OK, null, feed({ history: old })).state).toMatchObject({
    show: "waiting",
    why: expect.stringMatching(/isn’t known yet/),
  });
});

it("alerts about a strategy only once its candle has ended", () => {
  const rule = { kind: "strategy", strategy: "averages", side: "buy", size: "5m" } as const;
  const { bars } = sampleCandles("QQQ", "5");
  // Goes through the made-up prices to a candle that gave a signal
  const index = bars.findIndex((_, at) => {
    if (at < 100) return false;
    const seen = bars.slice(0, at + 1);
    const found = strategySignals(rule, seen, bars[at][0] + 360);
    return found?.found.at(-1) !== undefined && found.found.at(-1) === found.latest.at(-1);
  });
  expect(index).toBeGreaterThan(0);
  const ended = bars[index][0] + 300;
  const at = (now: number, before = { phase: "ok" as const, at: bars[index][0] }) =>
    judge(
      { ...monitor, rule },
      before,
      null,
      feed({
        now,
        quote: () => quote(100, now - 1),
        history: () => ({ bars: bars.slice(0, index + 1), readAt: now }),
      }),
    );
  expect(at(ended + 30).said).toBeNull();
  const found = at(ended + 70);
  expect(found).toMatchObject({ said: "alert", standing: { phase: "alert", at: ended } });
  // One from before it was added isn't news
  expect(judge({ ...monitor, rule }, null, null, feed()).said).toBeNull();
});
