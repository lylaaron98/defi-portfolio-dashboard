"use client";

import { ActionIcon, Button, Group, Text, useComputedColorScheme } from "@mantine/core";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import type {
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LogicalRange,
  UTCTimestamp,
} from "lightweight-charts";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { type Candle } from "../lib/candles";
import { dollars, percent } from "../lib/chart-data";
import { chartColors, moment, tickText } from "../lib/chart-look";
import classes from "./candle-chart.module.css";

interface CandleChartProps {
  name: string;
  candles: Candle[];
  /** True when each candle covers a day or longer, so its time of day means nothing. */
  daily: boolean;
  /** A line through the closes in place of candles. */
  line: boolean;
  /** Each has one value for each candle, or null before it starts. */
  averages: { name: string; values: (number | null)[] }[];
  /** The latest live price, drawn as a line across. It's never part of a candle. */
  live?: number | null;
  /** What to show first. A new `key` moves the chart there, and without `first` it fills the width. */
  view: { key: string; first?: number };
  /** Called when the oldest candles come close. */
  onNearStart: () => void;
  loading: boolean;
  /** Fills the height it's given, and lets the mouse wheel zoom straight away. */
  full: boolean;
}

interface Drawn {
  chart: IChartApi;
  candles: ISeriesApi<"Candlestick">;
  line: ISeriesApi<"Area">;
  averages: ISeriesApi<"Line">[];
}

const NEAR = 20;
const COMFORTABLE = 8;
const FEWEST = 5;
/** Empty candles kept free after the last one. */
const ROOM = 2;
const ZOOM = 1.5;

const at = (time: number) => time as UTCTimestamp;

export function CandleChart({
  name,
  candles,
  daily,
  line,
  averages,
  live,
  view,
  onNearStart,
  loading,
  full,
}: CandleChartProps) {
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [failed, setFailed] = useState(false);
  const [seen, setSeen] = useState<LogicalRange | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  /** How the chart was reached. The keyboard needs an outline, and a finger or a mouse doesn't. */
  const [focused, setFocused] = useState<"keys" | "pointer" | null>(null);
  const scheme = useComputedColorScheme("dark");
  const shownView = useRef("");
  const nearStart = useRef(onNearStart);
  useEffect(() => {
    nearStart.current = onNearStart;
  });

  useEffect(() => {
    let over = false;
    let chart: IChartApi | undefined;
    // Only this page needs the library, so the others never download it
    import("lightweight-charts")
      .then((library) => {
        if (over || !box.current) return;
        chart = library.createChart(box.current, {
          autoSize: true,
          // The page has the credit and the link the library's licence asks for
          layout: { attributionLogo: false, background: { color: "transparent" }, fontSize: 12 },
          rightPriceScale: { borderVisible: false },
          timeScale: { borderVisible: false, rightOffset: ROOM },
          crosshair: { mode: library.CrosshairMode.Normal },
          localization: { priceFormatter: (price: number) => price.toFixed(2) },
        });
        // Going back in time, the marked price is the last one in sight
        const marked = { priceLineSource: library.PriceLineSource.LastVisible };
        const quiet = { lastValueVisible: false, priceLineVisible: false };
        setDrawn({
          chart,
          candles: chart.addSeries(library.CandlestickSeries, { ...marked, borderVisible: false }),
          line: chart.addSeries(library.AreaSeries, { ...marked, lineWidth: 2 }),
          averages: [library.LineStyle.Solid, library.LineStyle.Dashed].map((lineStyle) =>
            chart!.addSeries(library.LineSeries, {
              ...quiet,
              crosshairMarkerVisible: false,
              lineStyle,
              lineWidth: 2,
            }),
          ),
        });
        chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
          setSeen(range);
          if (range && range.from < NEAR) nearStart.current();
        });
        chart.subscribeCrosshairMove(({ logical }) => setPicked(logical ?? null));
      })
      .catch(() => setFailed(true));
    return () => {
      over = true;
      chart?.remove();
      setDrawn(null);
    };
  }, []);

  useEffect(() => {
    if (!drawn) return;
    const colors = chartColors();
    const label = { color: colors.cross, labelBackgroundColor: colors.label };
    drawn.chart.applyOptions({
      layout: { textColor: colors.text, fontFamily: getComputedStyle(document.body).fontFamily },
      grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
      crosshair: { vertLine: label, horzLine: label },
    });
    drawn.candles.applyOptions({
      upColor: colors.gain,
      wickUpColor: colors.gain,
      downColor: colors.loss,
      wickDownColor: colors.loss,
    });
    drawn.line.applyOptions({
      lineColor: colors.accent,
      topColor: `${colors.accent}42`,
      bottomColor: "transparent",
    });
    drawn.averages.forEach((each, index) => each.applyOptions({ color: colors.averages[index] }));
  }, [drawn, scheme]);

  useEffect(() => {
    drawn?.candles.applyOptions({ visible: !line });
    drawn?.line.applyOptions({ visible: line });
  }, [drawn, line]);

  useEffect(() => {
    drawn?.chart.applyOptions({
      localization: { timeFormatter: (time: number) => moment(time, daily) },
      timeScale: { timeVisible: !daily, tickMarkFormatter: tickText },
    });
  }, [drawn, daily]);

  useEffect(() => {
    drawn?.chart.applyOptions({
      // Until the chart is picked, the wheel and an up or down swipe still scroll the page
      handleScroll: { mouseWheel: full || focused !== null, vertTouchDrag: full },
      handleScale: { mouseWheel: full || focused !== null },
    });
  }, [drawn, full, focused]);

  useEffect(() => {
    if (!drawn) return;
    drawn.candles.setData(candles.map((each) => ({ ...each, time: at(each.time) })));
    drawn.line.setData(candles.map(({ time, close }) => ({ time: at(time), value: close })));
    drawn.averages.forEach((each, index) =>
      each.setData(
        (averages[index]?.values ?? []).flatMap((value, place) =>
          value === null ? [] : [{ time: at(candles[place].time), value }],
        ),
      ),
    );
    if (shownView.current === view.key) return;
    shownView.current = view.key;
    const scale = drawn.chart.timeScale();
    const wide = Math.max(Math.floor((box.current?.clientWidth ?? 0) / COMFORTABLE), FEWEST);
    drawn.chart.priceScale("right").applyOptions({ autoScale: true });
    scale.setVisibleLogicalRange({
      from: view.first ?? candles.length - wide,
      to: candles.length - 1 + ROOM,
    });
  }, [drawn, candles, averages, view.key, view.first]);

  useEffect(() => {
    if (!drawn || live === undefined || live === null) return;
    const series = line ? drawn.line : drawn.candles;
    series.applyOptions({ lastValueVisible: false, priceLineVisible: false });
    const mark: IPriceLine = series.createPriceLine({
      price: live,
      color: chartColors().accent,
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: true,
      title: "Live",
    });
    return () => {
      series.removePriceLine(mark);
      series.applyOptions({ lastValueVisible: true, priceLineVisible: true });
    };
  }, [drawn, live, line, scheme]);

  const last = candles.length - 1;
  const reading = Math.min(Math.max(picked ?? last, 0), last);
  const read = candles[reading];

  const visible = useMemo(() => {
    if (!seen) return null;
    const shown = candles.slice(Math.max(Math.ceil(seen.from), 0), Math.floor(seen.to) + 1);
    if (!shown.length) return null;
    return {
      first: shown[0],
      last: shown[shown.length - 1],
      high: shown.reduce((most, { high }) => Math.max(most, high), -Infinity),
      low: shown.reduce((least, { low }) => Math.min(least, low), Infinity),
    };
  }, [candles, seen]);

  const zoom = (times: number) => {
    const scale = drawn?.chart.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (!scale || !range) return;
    const length = Math.max((range.to - range.from) * times, FEWEST);
    // The latest candle stays put while it's in sight
    const to = range.to >= last ? range.to : (range.from + range.to + length) / 2;
    scale.setVisibleLogicalRange({ from: to - length, to });
  };

  const pick = (index: number) => {
    if (!drawn) return;
    const range = drawn.chart.timeScale().getVisibleLogicalRange();
    if (range && (index < range.from || index > range.to)) {
      const by = index < range.from ? index - range.from : index - range.to;
      drawn.chart.timeScale().setVisibleLogicalRange({ from: range.from + by, to: range.to + by });
    }
    const { close, time } = candles[index];
    drawn.chart.setCrosshairPosition(close, at(time), line ? drawn.line : drawn.candles);
    setPicked(index);
  };

  const press = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") zoom(1 / ZOOM);
    else if (event.key === "-") zoom(ZOOM);
    else {
      const to = {
        ArrowLeft: reading - 1,
        ArrowRight: reading + 1,
        PageDown: reading - 10,
        PageUp: reading + 10,
        Home: 0,
        End: last,
      }[event.key];
      if (to === undefined) return;
      pick(Math.min(Math.max(to, 0), last));
    }
    setFocused("keys");
    event.preventDefault();
  };

  const change = percent(read.open, read.close);
  return (
    <div
      className={classes.chart}
      data-full={full || undefined}
      data-loading={loading || undefined}
    >
      <div aria-hidden className={classes.readout}>
        <span>{moment(read.time, daily)}</span>
        {(["open", "high", "low", "close"] as const).map((part) => (
          <span key={part}>
            {part[0].toUpperCase()} <b>{read[part].toFixed(2)}</b>
          </span>
        ))}
        <b data-tone={change.change < 0 ? "loss" : "gain"}>{change.text}</b>
      </div>
      {averages.length ? (
        <ul className={classes.legend}>
          {averages.map((each) => (
            <li key={each.name}>{each.name}</li>
          ))}
        </ul>
      ) : null}
      {failed ? (
        <Text role="alert" size="sm">
          The chart didn’t load. Reload the page to try again.
        </Text>
      ) : null}
      <div
        aria-label={`${name} price`}
        aria-valuemax={last}
        aria-valuemin={0}
        aria-valuenow={reading}
        aria-valuetext={`${moment(read.time, daily)}, ${dollars(read.close)}`}
        className={classes.plot}
        onBlur={() => {
          setFocused(null);
          drawn?.chart.clearCrosshairPosition();
          setPicked(null);
        }}
        data-focused={focused ?? undefined}
        onFocus={() => setFocused((by) => by ?? "keys")}
        onKeyDown={press}
        onPointerDown={({ currentTarget }) => {
          setFocused("pointer");
          currentTarget.focus({ preventScroll: true });
        }}
        ref={box}
        role="slider"
        tabIndex={0}
      />
      <Group className={classes.tools} gap="xs" justify="space-between" wrap="nowrap">
        <Text c="dimmed" className={classes.visible} size="xs">
          {visible
            ? `In view: ${percent(visible.first.open, visible.last.close).text}, high ${dollars(visible.high)}, low ${dollars(visible.low)}`
            : null}
        </Text>
        <Group gap={6} wrap="nowrap">
          {seen && seen.to < last ? (
            <Button
              onClick={() => drawn?.chart.timeScale().scrollToRealTime()}
              radius="xl"
              size="xs"
              variant="light"
            >
              Latest
            </Button>
          ) : null}
          <ActionIcon
            aria-label="Zoom out"
            onClick={() => zoom(ZOOM)}
            radius="xl"
            size="lg"
            variant="light"
          >
            <IconMinus size={16} />
          </ActionIcon>
          <ActionIcon
            aria-label="Zoom in"
            onClick={() => zoom(1 / ZOOM)}
            radius="xl"
            size="lg"
            variant="light"
          >
            <IconPlus size={16} />
          </ActionIcon>
        </Group>
      </Group>
    </div>
  );
}
