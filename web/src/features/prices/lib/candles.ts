import { type Bar, newYorkDate, time } from "./chart-data";

/** More than this and they're too thin to read. */
const MOST = 150;
const STEPS = [1, 5, 10, 15, 30, 60];

/** The date of the Monday of a bar's week. */
function weekOf(at: number) {
  const day = Date.parse(newYorkDate(at));
  return day - ((new Date(day).getUTCDay() + 6) % 7) * 86_400_000;
}

const joined = (bars: Bar[], key: (at: number) => string | number) => {
  const groups = new Map<string | number, Bar>();
  for (const bar of bars) {
    const [at, , high, low, close] = bar;
    const before = groups.get(key(at));
    groups.set(
      key(at),
      before
        ? [before[0], before[1], Math.max(before[2], high), Math.min(before[3], low), close]
        : bar,
    );
  }
  return [...groups.values()];
};

/** Joins short bars into longer ones until there are few enough to read. `covers` says how long. */
export function candles(bars: Bar[], minutes: number | null): { bars: Bar[]; covers: string } {
  if (minutes === null) {
    return bars.length > MOST
      ? { bars: joined(bars, weekOf), covers: "a week" }
      : { bars, covers: "a day" };
  }
  const longer = STEPS.filter((step) => step >= minutes && step % minutes === 0);
  for (const step of longer) {
    const found =
      step === minutes
        ? bars
        : joined(bars, (at) => {
            const [hour, minute] = time(at).split(":").map(Number);
            return `${newYorkDate(at)} ${Math.floor((hour * 60 + minute) / step)}`;
          });
    if (found.length <= MOST || step === longer[longer.length - 1]) {
      const covers = step === 60 ? "an hour" : step === 1 ? "a minute" : `${step} minutes`;
      return { bars: found, covers };
    }
  }
  return { bars, covers: `${minutes} minutes` };
}

/** The average of the last `count` closes at each bar, or null until there are that many. */
export function averages(bars: Bar[], count: number): (number | null)[] {
  let sum = 0;
  return bars.map((bar, index) => {
    sum += bar[4] - (index >= count ? bars[index - count][4] : 0);
    return index >= count - 1 ? sum / count : null;
  });
}
