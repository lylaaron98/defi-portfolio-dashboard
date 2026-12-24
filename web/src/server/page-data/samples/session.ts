// SYNTHETIC: one made-up day by the minute, from the same prices as the sample charts
import type { PriceSymbol } from "@/features/prices/lib/chart-data";
import { samplePrice, SESSION } from "@/features/prices/lib/sample-prices";
import type { Session } from "@/features/replay/lib/types";
import { seeded, tradingDays } from "./made-up";
import { sampleRuns } from "./test-runs";

const DAYS = tradingDays(252);
/** The first day has none before it to compare with. */
const REPLAYABLE = DAYS.slice(1).reverse();

function minutesOf(symbol: PriceSymbol, dayIndex: number) {
  const start = (dayIndex - DAYS.length) * SESSION;
  const random = seeded(dayIndex * 7 + (symbol === "QQQ" ? 1 : 2));
  return Array.from({ length: SESSION }, (_, minute) => {
    const open = samplePrice(symbol, start + minute);
    const close = samplePrice(symbol, start + minute + 1);
    // Busier near the open and the close, as real days are
    const fromMiddle = Math.abs(minute / SESSION - 0.5) * 2;
    return {
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: Math.round((0.35 + fromMiddle ** 3) * (0.5 + random()) * 100_000),
    };
  });
}

export function sampleSession(symbol: PriceSymbol, asked?: string): Session {
  const day = asked && REPLAYABLE.includes(asked) ? asked : REPLAYABLE[0];
  const index = DAYS.indexOf(day);
  const yesterday = minutesOf(symbol, index - 1);
  return {
    symbol,
    day,
    days: REPLAYABLE,
    minutes: minutesOf(symbol, index),
    before: {
      high: Math.max(...yesterday.map(({ high }) => high)),
      low: Math.min(...yesterday.map(({ low }) => low)),
      close: yesterday[yesterday.length - 1].close,
    },
    trades: sampleRuns()
      .filter((run) => run.symbol === symbol)
      .flatMap(({ rule, trades }) =>
        trades
          .filter((trade) => trade.day === day)
          .map(({ boughtAt, soldAt }) => ({ rule, boughtAt, soldAt })),
      ),
  };
}
