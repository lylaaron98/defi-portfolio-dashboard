// SYNTHETIC: made-up gaps, to show how the report will read
import type { DayState, Gap, PriceDataReport } from "@/features/price-data/lib/types";
import { lastDays, tradingDays } from "./made-up";

const SHARE_DAYS = tradingDays(30);
const COIN_DAYS = lastDays(30);

const GAPS: Gap[] = [
  {
    id: "spy-halt",
    name: "SPY",
    day: SHARE_DAYS[8],
    from: "11:02",
    to: "11:07",
    minutes: 5,
    reason: "Trading was paused",
  },
  {
    id: "qqq-calls-quiet",
    name: "QQQ options",
    day: SHARE_DAYS[12],
    from: "12:10",
    to: "13:45",
    minutes: 95,
    reason: "Nobody traded these contracts",
  },
  {
    id: "qqq-missing",
    name: "QQQ",
    day: SHARE_DAYS[17],
    from: "14:31",
    to: "14:52",
    minutes: 21,
    reason: null,
  },
  {
    id: "spy-options-early",
    name: "SPY options",
    day: SHARE_DAYS[19],
    from: "13:00",
    to: "16:00",
    minutes: 180,
    reason: "The market closed early",
  },
  {
    id: "spy-options-failed",
    name: "SPY options",
    day: SHARE_DAYS[24],
    from: "09:30",
    to: "10:04",
    minutes: 34,
    reason: null,
  },
  {
    id: "eth-upkeep",
    name: "ETH",
    day: COIN_DAYS[21],
    from: "06:00",
    to: "06:40",
    minutes: 40,
    reason: "The exchange was closed for upkeep",
  },
];

const states = (name: string, days: string[]) =>
  days.map((day) => {
    const gaps = GAPS.filter((gap) => gap.name === name && gap.day === day);
    const state: DayState = !gaps.length
      ? "complete"
      : gaps.some(({ reason }) => reason === null)
        ? "unexplained"
        : "explained";
    return { day, state };
  });

export function samplePriceData(): PriceDataReport {
  const shares = { kind: "Share prices", hours: "09:30 to 16:00, New York", from: "2024-01-08" };
  const options = { kind: "Option prices", hours: "09:30 to 16:00, New York", from: "2025-12-08" };
  const coins = { kind: "Coin prices", hours: "Always open, UTC", from: "2024-01-08" };
  return {
    gaps: [...GAPS].sort((a, b) => b.day.localeCompare(a.day)),
    coverage: [
      { name: "QQQ", ...shares, prices: 195_600, days: states("QQQ", SHARE_DAYS) },
      { name: "SPY", ...shares, prices: 195_600, days: states("SPY", SHARE_DAYS) },
      { name: "QQQ options", ...options, prices: 812_400, days: states("QQQ options", SHARE_DAYS) },
      { name: "SPY options", ...options, prices: 934_100, days: states("SPY options", SHARE_DAYS) },
      { name: "ETH", ...coins, prices: 1_051_200, days: states("ETH", COIN_DAYS) },
      { name: "BTC", ...coins, prices: 1_051_200, days: states("BTC", COIN_DAYS) },
    ],
  };
}
