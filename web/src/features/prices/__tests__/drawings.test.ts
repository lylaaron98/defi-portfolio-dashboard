// SYNTHETIC: every price here is made up
import { candles, lengthOf } from "../lib/candles";
import { distance, type Drawing, placeOf, retraced, snapped, tooEarly } from "../lib/drawings";
import { sampleCandles } from "../lib/sample-prices";

const clock = (text: string) => Date.parse(`${text}Z`) / 1000;
const short = candles(sampleCandles("QQQ", "5").bars, "5m");
const hours = candles(sampleCandles("QQQ", "30").bars, "1h");
const days = candles(sampleCandles("QQQ", "day").bars, "1d");

it("keeps a place in the same stretch of time when the candles change", () => {
  const time = clock("2026-01-07T11:40:00");
  expect(short[placeOf(time, short, lengthOf("5m"))!].time).toBe(time);
  expect(hours[placeOf(time, hours, lengthOf("1h"))!].time).toBe(clock("2026-01-07T11:30:00"));
  expect(days[placeOf(time, days, lengthOf("1d"))!].time).toBe(clock("2026-01-07T00:00:00"));
  // A whole day's place goes to that day's first candle, not to the evening before
  const day = clock("2026-01-07T00:00:00");
  expect(short[placeOf(day, short, lengthOf("5m"))!].time).toBe(clock("2026-01-07T09:30:00"));
  expect(placeOf(short[0].time - (short[0].time % 86_400), short, lengthOf("5m"))).toBe(0);
});

it("says when a line starts before the first candle", () => {
  const time = short[0].time - 60;
  expect(placeOf(time, short, 300)).toBeNull();
  const line: Drawing = {
    id: "a",
    tool: "line",
    places: [
      { time, price: 1 },
      { time: short[3].time, price: 2 },
    ],
  };
  expect(tooEarly(line, short, 300)).toBe(true);
  // One across the chart is the same wherever it starts
  expect(tooEarly({ ...line, tool: "level" }, short, 300)).toBe(false);
});

it("measures how much of a move has gone back", () => {
  const move = [
    { time: 0, price: 100 },
    { time: 60, price: 200 },
  ];
  expect(retraced(move, 0)).toBe(200);
  expect(retraced(move, 0.618)).toBeCloseTo(138.2);
  expect(retraced(move, 1)).toBe(100);
});

it("takes a candle's own price when it's close, and rounds to a cent otherwise", () => {
  const candle = { time: 0, open: 10, high: 12, low: 9, close: 11, volume: null };
  expect(snapped(11.9, candle, 0.2)).toBe(12);
  expect(snapped(11.512, candle, 0.2)).toBe(11.51);
});

it("measures from a line's end once past it", () => {
  const [from, to] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ];
  expect(distance({ x: 5, y: 3 }, from, to)).toBe(3);
  expect(distance({ x: 13, y: 4 }, from, to)).toBe(5);
});
