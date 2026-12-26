import { Panel } from "@/components/page/panel";
import { SIZES } from "@/features/prices/lib/candles";
import { day, dollars, time } from "@/features/prices/lib/chart-data";
import { Skeleton, Text } from "@mantine/core";
import { dayOf, FIVE, type Preview } from "../lib/check";
import type { Monitor } from "../lib/monitors";
import classes from "./signals.module.css";

const OFTEN = 12;
const LATEST = 4;

const headline = ({ alerts: { length } }: Preview) =>
  length === 0
    ? "It wouldn’t have alerted"
    : `It would have alerted ${length === 1 ? "once" : `${length} times`}`;

const tip = ({ alerts }: Preview, { rule }: Pick<Monitor, "rule">) => {
  const strategy = rule.kind === "strategy";
  if (alerts.length > OFTEN) {
    return strategy
      ? " That’s often. Longer candles would alert less."
      : " That’s often. A limit further away, or “at most once an hour”, would alert less.";
  }
  return !alerts.length && rule.kind === "move" ? " A smaller move would alert sooner." : "";
};

/** The prices, what they're compared with, and a dot at each alert. */
function Plot({ found, symbol }: { found: Preview; symbol: string }) {
  const { bars, limits, alerts } = found;
  const known = limits.filter((limit) => limit !== null);
  const closes = bars.map(([, , , , close]) => close);
  const [low, high] = [Math.min(...closes), Math.max(...closes)];
  // A limit far from the price would flatten the line, so it can go off the edge
  const room = (high - low || 1) * 0.35;
  const near = known.filter((limit) => limit > low - room && limit < high + room);
  const [bottom, top] = [Math.min(low, ...near), Math.max(high, ...near)];
  const across = (index: number) => (index / (bars.length - 1 || 1)) * 100;
  const down = (price: number) => 4 + ((top - price) / (top - bottom || 1)) * 92;
  const place = new Map(bars.map(([at], index) => [at + FIVE, index]));

  const line = (values: (number | null)[], daily: boolean) => {
    let path = "";
    let on = false;
    values.forEach((value, index) => {
      if (value === null || value < bottom || value > top) return void (on = false);
      const fresh = daily && index > 0 && dayOf(bars[index][0]) !== dayOf(bars[index - 1][0]);
      path += `${on && !fresh ? "L" : "M"}${across(index).toFixed(2)} ${down(value).toFixed(2)}`;
      on = true;
    });
    return path;
  };
  const days = bars.reduce<{ at: number; index: number; count: number }[]>((all, [at], index) => {
    const last = all[all.length - 1];
    if (last && dayOf(last.at) === dayOf(at)) last.count += 1;
    else all.push({ at, index, count: 1 });
    return all;
  }, []);
  /** An alert of a longer candle falls at the end of the bar before it. */
  const indexOf = (at: number) =>
    place.get(at) ?? Math.max(bars.findIndex(([start]) => start >= at) - 1, 0);

  return (
    <div>
      <div
        aria-label={`${symbol} over ${found.days} trading days, from ${dollars(low)} to ${dollars(high)}. ${headline(found)}.`}
        className={classes.plot}
        role="img"
      >
        <svg aria-hidden preserveAspectRatio="none" viewBox="0 0 100 100">
          {days.slice(1).map(({ index }) => (
            <path className={classes.day} d={`M${across(index)} 0V100`} key={index} />
          ))}
          <path className={classes.compared} d={line(limits, true)} />
          <path d={line(closes, false)} />
        </svg>
        {alerts.map(({ at, price }) => (
          <span
            className={classes.dot}
            key={at}
            style={{ left: `${across(indexOf(at))}%`, top: `${down(price)}%` }}
          />
        ))}
        <span className={classes.edge} style={{ top: -8 }}>
          {dollars(top)}
        </span>
        <span className={classes.edge} style={{ bottom: -8 }}>
          {dollars(bottom)}
        </span>
      </div>
      <div aria-hidden className={classes.days}>
        {days.map(({ at, count }) => (
          <span key={at} style={{ flex: `${count} 1 0`, overflow: "hidden", whiteSpace: "nowrap" }}>
            {count / bars.length > 0.09 ? day(at) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

interface PreviewPanelProps {
  monitor: Pick<Monitor, "symbol" | "rule"> | null;
  found: Preview | null;
  loading: boolean;
  problem?: string;
}

/** What a monitor would have done. It counts alerts and nothing else: no profit, and no forecast. */
export function PreviewPanel({ monitor, found, loading, problem }: PreviewPanelProps) {
  if (!monitor || !found) {
    return (
      <Panel order={2} title="Over the last days">
        {loading ? (
          <Skeleton aria-label="Reading past prices" height={320} radius="lg" />
        ) : (
          <Text c="dimmed" role="status" size="sm">
            {problem ??
              (monitor
                ? "There aren’t enough past prices to try this on."
                : "Fill in the sentence to see how often it would have alerted.")}
          </Text>
        )}
      </Panel>
    );
  }
  const { alerts, days } = found;
  const { rule, symbol } = monitor;
  return (
    <Panel
      note={`${symbol} over the last ${days === 1 ? "trading day" : `${days} trading days`}.${tip(found, monitor)}`}
      order={2}
      title={headline(found)}
    >
      <Plot found={found} symbol={symbol} />
      {alerts.length ? (
        <ul className={classes.times}>
          <li>
            <Text c="dimmed" size="sm" span>
              Latest
            </Text>
          </li>
          {alerts
            .slice(-LATEST)
            .reverse()
            .map(({ at }) => (
              <li key={at}>
                {day(at)}, {time(at)}
              </li>
            ))}
        </ul>
      ) : null}
      <Text c="dimmed" size="xs">
        This shows how often, not whether acting on it would have made money, and it says nothing
        about what comes next. New York time.{" "}
        {rule.kind === "strategy"
          ? `It goes by ${SIZES[rule.size].minutes}-minute candles, as the live check does.`
          : "It goes by 5-minute prices. The live check looks every few seconds, so it can alert sooner and more often."}
      </Text>
    </Panel>
  );
}
