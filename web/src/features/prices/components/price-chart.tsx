"use client";

import { type KeyboardEvent, type PointerEvent, useState } from "react";
import {
  type Bar,
  day,
  dayAndYear,
  dollars,
  type Point,
  type Range,
  time,
} from "../lib/chart-data";
import { across, dateLabels, down, pathThrough, type Scale, scaleFor } from "../lib/scale";
import classes from "./price-chart.module.css";

interface PriceChartProps {
  name: string;
  points: Point[];
  range: Range;
  /** Drawn in place of the line, one for each point. */
  candles?: Bar[];
  /** Drawn over the prices. Each has one value for each stored point, or null before it starts. */
  averages?: { name: string; values: (number | null)[] }[];
  /** A price to compare with, drawn as a dashed line. */
  base?: { price: number; label: string };
  /** Said under the chart, after the time zone. */
  note?: string;
  /** Fades the chart while another range loads. */
  loading: boolean;
}

const minutesIntoDay = (at: number) => {
  const [hours, minutes] = time(at).split(":").map(Number);
  return hours * 60 + minutes;
};

/** Where the main session starts and ends, for shading it on a one-day chart. */
function mainSession(points: Point[]) {
  const inside = points.flatMap(({ at }, index) => {
    const minute = minutesIntoDay(at);
    return minute >= 570 && minute < 960 ? [index] : [];
  });
  // Nothing to shade when the main session is all there is
  return inside.length && inside.length < points.length
    ? [inside[0], inside[inside.length - 1]]
    : null;
}

/** An average's line. It starts where there are enough prices behind it. */
function averagePath(values: (number | null)[], scale: Scale, count: number) {
  let started = false;
  return values
    .map((value, index) => {
      if (value === null) return "";
      const move = started ? "L" : "M";
      started = true;
      return `${move}${across(index, count).toFixed(3)} ${down(scale, value).toFixed(3)}`;
    })
    .join("");
}

/** The thin line covers every price in that time, and the thick one goes from its first to its last. */
function Candles({ bars, scale, count }: { bars: Bar[]; scale: Scale; count: number }) {
  const width = Math.min((100 / Math.max(count - 1, 1)) * 0.64, 2.4);
  return bars.map(([at, open, high, low, close], index) => {
    const middle = across(index, count);
    const [top, bottom] = [down(scale, Math.max(open, close)), down(scale, Math.min(open, close))];
    return (
      <g className={classes.candle} data-tone={close < open ? "loss" : "gain"} key={at}>
        <line x1={middle} x2={middle} y1={down(scale, high)} y2={down(scale, low)} />
        <rect
          height={Math.max(bottom - top, 0.3)}
          width={width}
          x={middle - width / 2}
          y={Math.min(top, 99.7)}
        />
      </g>
    );
  });
}

export function PriceChart({
  name,
  points,
  range,
  candles,
  averages = [],
  base,
  note,
  loading,
}: PriceChartProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const count = points.length;
  const scale = scaleFor([
    ...points.map(({ price }) => price),
    ...(candles?.flatMap(([, , high, low]) => [high, low]) ?? []),
    ...averages.flatMap(({ values }) => values.filter((value) => value !== null)),
    ...(base ? [base.price] : []),
  ]);
  const stored = points.filter((point) => !point.live);
  const live = points.slice(stored.length);
  const last = points[count - 1];
  const session = range === "1d" ? mainSession(stored) : null;
  const shown = picked === null ? null : points[Math.min(picked, count - 1)];
  const candle = picked === null ? undefined : candles?.[picked];
  const left = picked === null ? 0 : across(Math.min(picked, count - 1), count);
  const when = (at: number) =>
    range === "1d" || range === "1w" || range === "1m" ? `${day(at)}, ${time(at)}` : dayAndYear(at);

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const part = (event.clientX - box.left) / box.width;
    setPicked(Math.round(Math.min(Math.max(part, 0), 1) * (count - 1)));
  };

  const step = (event: KeyboardEvent) => {
    const from = picked ?? count - 1;
    const page = Math.max(Math.round(count / 10), 1);
    const to = {
      ArrowLeft: from - 1,
      ArrowRight: from + 1,
      PageDown: from - page,
      PageUp: from + page,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setPicked(Math.min(Math.max(to, 0), count - 1));
  };

  return (
    <div className={classes.chart} data-loading={loading || undefined}>
      {averages.length ? (
        <ul className={classes.legend}>
          {averages.map(({ name: average }) => (
            <li key={average}>{average}</li>
          ))}
        </ul>
      ) : null}
      <div
        aria-label={`${name} price`}
        aria-valuemax={count - 1}
        aria-valuemin={0}
        aria-valuenow={Math.min(picked ?? count - 1, count - 1)}
        aria-valuetext={`${when((shown ?? last).at)}, ${dollars((shown ?? last).price)}`}
        className={classes.plot}
        onBlur={() => setPicked(null)}
        onKeyDown={step}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(null)}
        onPointerMove={pick}
        role="slider"
        tabIndex={0}
      >
        {scale.ticks.map((tick) => (
          <div className={classes.tick} key={tick} style={{ top: `${down(scale, tick)}%` }}>
            <span>{tick.toFixed(2)}</span>
          </div>
        ))}
        <svg
          aria-hidden
          className="uncover"
          key={`${name} ${range} ${candles ? "candles" : "line"}`}
          preserveAspectRatio="none"
          viewBox="0 0 100 100"
        >
          <defs>
            <linearGradient id="price-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopOpacity="0.26" style={{ stopColor: "var(--app-accent)" }} />
              <stop offset="100%" stopOpacity="0" style={{ stopColor: "var(--app-accent)" }} />
            </linearGradient>
          </defs>
          {session ? (
            <rect
              className={classes.session}
              height="100"
              width={across(session[1], count) - across(session[0], count)}
              x={across(session[0], count)}
              y="0"
            />
          ) : null}
          {candles ? null : (
            <path
              d={`${pathThrough(stored, scale, 0, count)}V100H0Z`}
              fill="url(#price-fill)"
              stroke="none"
            />
          )}
          {base ? (
            <line
              className={classes.base}
              x1="0"
              x2="100"
              y1={down(scale, base.price)}
              y2={down(scale, base.price)}
            />
          ) : null}
          {candles ? (
            <Candles bars={candles} count={count} scale={scale} />
          ) : (
            <path className={classes.line} d={pathThrough(stored, scale, 0, count)} />
          )}
          {averages.map(({ name: average, values }) => (
            <path className={classes.average} d={averagePath(values, scale, count)} key={average} />
          ))}
          {live.length ? (
            <>
              {/* Dashed, because no prices are stored for the time between them */}
              <path
                className={classes.gap}
                d={pathThrough(
                  [stored[stored.length - 1], live[0]],
                  scale,
                  stored.length - 1,
                  count,
                )}
              />
              <path className={classes.line} d={pathThrough(live, scale, stored.length, count)} />
            </>
          ) : null}
        </svg>
        {live.length && !shown ? (
          <span
            className={classes.dot}
            data-live
            style={{ left: "100%", top: `${down(scale, last.price)}%` }}
          />
        ) : null}
        {shown ? (
          <>
            <div className={classes.cross} style={{ left: `${left}%` }} />
            <span
              className={classes.dot}
              style={{ left: `${left}%`, top: `${down(scale, shown.price)}%` }}
            />
            <div
              className={classes.readout}
              style={{ left: `${left}%`, transform: `translateX(-${left}%)` }}
            >
              <strong>{dollars(shown.price)}</strong>
              {candle ? (
                <span>
                  High {dollars(candle[2])}, low {dollars(candle[3])}
                </span>
              ) : null}
              <span>
                {when(shown.at)}
                {shown.live ? ", live" : ""}
              </span>
            </div>
          </>
        ) : null}
      </div>
      <div aria-hidden className={classes.dates}>
        {dateLabels(points, range).map(({ left, text }) => (
          <span key={left} style={{ left: `${left}%` }}>
            {text}
          </span>
        ))}
      </div>
      <p className={classes.note}>
        New York time.{note ? ` ${note}` : ""}
        {session ? " The shaded part is the main session, 09:30 to 16:00." : ""}
        {base ? ` The dashed line is ${base.label}.` : ""}
      </p>
    </div>
  );
}
