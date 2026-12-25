"use client";

import { across, down, type Scale, scaleFor } from "@/features/prices/lib/scale";
import { IconArrowDown, IconArrowUp } from "@tabler/icons-react";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useId, useState } from "react";
import classes from "./line-chart.module.css";

export interface Series {
  name: string;
  /** One value for each place along the chart. It can stop early. */
  values: number[];
  /** A thinner dashed line, for something to compare the main line with. */
  plain?: boolean;
}

export interface Mark {
  index: number;
  value: number;
  side: "buy" | "sell";
  /** Placed by the person, not by a rule. */
  own?: boolean;
}

interface LineChartProps {
  label: string;
  series: Series[];
  /** What a place along the chart is called, such as its date. */
  at: (index: number) => string;
  format: (value: number) => string;
  /** How to write the numbers beside the chart, when that differs. */
  axis?: (value: number) => string;
  dates?: { index: number; text: string }[];
  levels?: { name: string; value: number }[];
  marks?: Mark[];
  /** How many places there are, when the lines don't reach the end yet. */
  count?: number;
  scale?: Scale;
  behind?: ReactNode;
  height?: number;
  /** Skips the opening movement, for a chart that is redrawn often. */
  still?: boolean;
}

/** A line, or a few to compare, read with a pointer, a finger or the arrow keys. */
export function LineChart({
  label,
  series,
  at,
  format,
  axis = format,
  dates = [],
  levels = [],
  marks = [],
  count = Math.max(...series.map(({ values }) => values.length)),
  scale = scaleFor([
    ...series.flatMap(({ values }) => values),
    ...levels.map(({ value }) => value),
  ]),
  behind,
  height,
  still,
}: LineChartProps) {
  const fill = useId();
  const [picked, setPicked] = useState<number | null>(null);
  const last = Math.max(...series.map(({ values }) => values.length)) - 1;
  const reading = Math.min(picked ?? last, last);
  const left = across(reading, count);
  const [main] = series;

  const path = (values: number[]) =>
    values
      .map(
        (value, index) =>
          `${index ? "L" : "M"}${across(index, count).toFixed(3)} ${down(scale, value).toFixed(3)}`,
      )
      .join("");

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const part = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
    setPicked(Math.min(Math.round(part * (count - 1)), last));
  };

  const step = (event: KeyboardEvent) => {
    const page = Math.max(Math.round(last / 10), 1);
    const to = {
      ArrowLeft: reading - 1,
      ArrowRight: reading + 1,
      PageDown: reading - page,
      PageUp: reading + page,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setPicked(Math.min(Math.max(to, 0), last));
  };

  const read = series.flatMap(({ name, values, plain }) =>
    values[reading] === undefined ? [] : [{ name, plain, value: values[reading] }],
  );

  return (
    <div>
      {series.length > 1 ? (
        <ul className={classes.legend}>
          {series.map(({ name, plain }) => (
            <li data-plain={plain || undefined} key={name}>
              {name}
            </li>
          ))}
        </ul>
      ) : null}
      <div
        aria-label={label}
        aria-valuemax={last}
        aria-valuemin={0}
        aria-valuenow={reading}
        aria-valuetext={`${at(reading)}: ${read
          .map(({ name, value }) => (series.length > 1 ? `${name} ` : "") + format(value))
          .join(", ")}`}
        className={classes.plot}
        onBlur={() => setPicked(null)}
        onKeyDown={step}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(null)}
        onPointerMove={pick}
        role="slider"
        style={height ? ({ "--height": `${height}px` } as CSSProperties) : undefined}
        tabIndex={0}
      >
        {scale.ticks.map((tick) => (
          <div className={classes.tick} key={tick} style={{ top: `${down(scale, tick)}%` }}>
            <span>{axis(tick)}</span>
          </div>
        ))}
        {behind}
        <svg
          aria-hidden
          className={still ? undefined : "uncover"}
          preserveAspectRatio="none"
          viewBox="0 0 100 100"
        >
          <defs>
            <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopOpacity="0.2" style={{ stopColor: "var(--app-accent)" }} />
              <stop offset="100%" stopOpacity="0" style={{ stopColor: "var(--app-accent)" }} />
            </linearGradient>
          </defs>
          <path d={`${path(main.values)}V100H0Z`} fill={`url(#${fill})`} stroke="none" />
          {levels.map(({ name, value }) => (
            <line
              className={classes.level}
              key={name}
              x1="0"
              x2="100"
              y1={down(scale, value)}
              y2={down(scale, value)}
            />
          ))}
          {/* The main line goes on last, over the others */}
          {[...series].reverse().map(({ name, values, plain }) => (
            <path
              className={classes.line}
              d={path(values)}
              data-plain={plain || undefined}
              key={name}
            />
          ))}
        </svg>
        {apart(levels.map(({ name, value }) => ({ name, top: down(scale, value) }))).map(
          ({ name, top }) => (
            <span className={classes.levelName} key={name} style={{ top: `${top}%` }}>
              {name}
            </span>
          ),
        )}
        {marks.map(({ index, value, side, own }, place) => (
          <span
            aria-hidden
            className={classes.mark}
            data-own={own || undefined}
            data-side={side}
            key={`${index} ${side} ${place}`}
            style={{ left: `${across(index, count)}%`, top: `${down(scale, value)}%` }}
          >
            {side === "buy" ? (
              <IconArrowUp size={12} stroke={2.5} />
            ) : (
              <IconArrowDown size={12} stroke={2.5} />
            )}
          </span>
        ))}
        {picked === null ? null : (
          <>
            <div className={classes.cross} style={{ left: `${left}%` }} />
            {read.map(({ name, plain, value }) => (
              <span
                className={classes.dot}
                data-plain={plain || undefined}
                key={name}
                style={{ left: `${left}%`, top: `${down(scale, value)}%` }}
              />
            ))}
            <div
              className={classes.readout}
              style={{ left: `${left}%`, transform: `translateX(-${left}%)` }}
            >
              {read.map(({ name, value }) => (
                <b key={name}>
                  {series.length > 1 ? `${name} ` : ""}
                  {format(value)}
                </b>
              ))}
              <span>{at(reading)}</span>
            </div>
          </>
        )}
      </div>
      <div aria-hidden className={classes.dates}>
        {dates.map(({ index, text }) => (
          <span key={index} style={{ left: `${across(index, count)}%` }}>
            {text}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Moves names down until none covers another. Heights are parts of a hundred. */
export function apart(names: { name: string; top: number }[], gap = 6) {
  let above = -Infinity;
  return [...names]
    .sort((a, b) => a.top - b.top)
    .map(({ name, top }) => {
      above = Math.max(top, above + gap);
      return { name, top: above };
    });
}

/** A few evenly spaced names under a chart, kept clear of its two ends. */
export function spread(count: number, name: (index: number) => string, places = 5) {
  const indexes = Array.from({ length: places }, (_, place) =>
    Math.round(((place + 0.5) / places) * (count - 1)),
  );
  // A short chart has fewer places than names
  return [...new Set(indexes)].map((index) => ({ index, text: name(index) }));
}
