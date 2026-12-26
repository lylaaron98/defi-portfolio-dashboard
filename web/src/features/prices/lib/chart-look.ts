import type { TickMarkType } from "lightweight-charts";

/** The app's own colours. A canvas can't read them from the styles by itself. */
export function chartColors() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string) => styles.getPropertyValue(`--app-${name}`).trim();
  const ink = read("ink").split(/\s+/).join(", ");
  return {
    text: read("muted"),
    grid: `rgba(${ink}, 0.07)`,
    cross: `rgba(${ink}, 0.4)`,
    label: read("raised"),
    accent: read("accent"),
    gain: read("gain"),
    loss: read("loss"),
    lines: {
      blue: read("line-blue"),
      amber: read("line-amber"),
      violet: read("line-violet"),
      muted: read("muted"),
    },
  };
}

/** Candle times are New York's clock written as UTC, so they're read back as UTC. */
const written = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
  return (clock: number) => format.format(clock * 1000);
};
const hour = written({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const day = written({ day: "numeric", month: "short" });
const month = written({ month: "short" });
const year = written({ year: "numeric" });
const date = written({ day: "numeric", month: "short", year: "numeric" });

/** Such as "7 Jan 2026, 09:30", or only the date for candles of a day or longer. */
export const moment = (clock: number, daily: boolean) =>
  daily ? date(clock) : `${date(clock)}, ${hour(clock)}`;

/** What's written under the chart where a new year, month, day or time starts. */
export function tickText(clock: number, type: TickMarkType) {
  // The library's own numbers: 0 for a year, 1 for a month, 2 for a day, then times
  return [year, month, day][type]?.(clock) ?? hour(clock);
}
