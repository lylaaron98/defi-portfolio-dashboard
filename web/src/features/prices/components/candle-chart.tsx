"use client";

import { ActionIcon, Button, Group, Text, useComputedColorScheme } from "@mantine/core";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import type {
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LogicalRange,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Drawings } from "../hooks/use-drawings";
import { useStudySeries } from "../hooks/use-study-series";
import type { Candle } from "../lib/candles";
import { dollars, percent } from "../lib/chart-data";
import { chartColors, moment, tickText } from "../lib/chart-look";
import { DrawingLayer } from "../lib/drawing-layer";
import { type Drawing, snapped, type Spot, TOOLS } from "../lib/drawings";
import type { Signal } from "../lib/strategies";
import { type StudyLine, type StudyName, study } from "../lib/studies";
import classes from "./candle-chart.module.css";
import { DrawingSurface } from "./drawing-surface";

interface CandleChartProps {
  name: string;
  candles: Candle[];
  /** True when each candle covers a day or longer, so its time of day means nothing. */
  daily: boolean;
  /** A line through the closes in place of candles. */
  line: boolean;
  /** How long each candle lasts, in seconds. */
  length: number;
  /** What's worked out from the prices, with one value for each candle in every line. */
  studies: { name: StudyName; lines: StudyLine[] }[];
  /** Candles where the chosen strategy's rule was met. */
  signals: Signal[];
  drawings: Drawings;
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
  markers: ISeriesMarkersPluginApi<Time>[];
  layer: DrawingLayer;
}

const NEAR = 20;
const COMFORTABLE = 8;
const FEWEST = 5;
/** Empty candles kept free after the last one. */
const ROOM = 2;
const ZOOM = 1.5;
/** With more marks than this in view, their words would cover each other. */
const MOST_WORDS = 14;
const NAMES = { buy: "Buy", sell: "Sell" };
const COLOR_OF = {
  blue: "var(--app-line-blue)",
  amber: "var(--app-line-amber)",
  violet: "var(--app-line-violet)",
  muted: "var(--app-muted)",
};
const volumeText = new Intl.NumberFormat("en-US", { notation: "compact" });

const at = (time: number) => time as UTCTimestamp;

export function CandleChart({
  name,
  candles,
  daily,
  line,
  length,
  studies,
  signals,
  drawings,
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
  /** A drawing on its way, before it's kept. */
  const [draft, setDraft] = useState<Drawing | null>(null);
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
        const candles = chart.addSeries(library.CandlestickSeries, {
          ...marked,
          borderVisible: false,
        });
        const line = chart.addSeries(library.AreaSeries, { ...marked, lineWidth: 2 });
        setDrawn({
          chart,
          candles,
          line,
          // A hidden one draws nothing, so both have the marks and the drawings
          markers: [candles, line].map((each) => library.createSeriesMarkers(each, [])),
          layer: new DrawingLayer(chart, candles, [candles, line]),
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
    if (shownView.current === view.key) return;
    shownView.current = view.key;
    const scale = drawn.chart.timeScale();
    const wide = Math.max(Math.floor((box.current?.clientWidth ?? 0) / COMFORTABLE), FEWEST);
    drawn.chart.priceScale("right").applyOptions({ autoScale: true });
    scale.setVisibleLogicalRange({
      from: view.first ?? candles.length - wide,
      to: candles.length - 1 + ROOM,
    });
  }, [drawn, candles, view.key, view.first]);

  useStudySeries(drawn?.chart, candles, studies, scheme);

  const near = seen
    ? signals.filter(({ index }) => index >= seen.from && index <= seen.to).length
    : 0;
  const words = near <= MOST_WORDS;
  useEffect(() => {
    if (!drawn) return;
    const colors = chartColors();
    const marks = signals.map(({ index, side }) => ({
      time: at(candles[index].time),
      position: side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
      shape: side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
      color: side === "buy" ? colors.gain : colors.loss,
      text: words ? NAMES[side] : undefined,
    }));
    drawn.markers.forEach((each) => each.setMarkers(marks));
  }, [drawn, candles, signals, words, scheme]);

  const { list, selected, tool, select } = drawings;
  const shown = useMemo(
    () => (draft ? [...list.filter(({ id }) => id !== draft.id), draft] : list),
    [list, draft],
  );
  useEffect(() => {
    if (!drawn) return;
    const colors = chartColors();
    drawn.layer.show({
      drawings: shown,
      selected: draft?.id ?? selected,
      candles,
      length,
      color: colors.accent,
      text: colors.text,
      surface: colors.label,
    });
  }, [drawn, shown, draft, selected, candles, length, scheme]);

  const picking = useRef(select);
  useEffect(() => {
    picking.current = select;
  });
  useEffect(() => {
    if (!drawn) return;
    const pickUp = ({ point, paneIndex }: { point?: Spot; paneIndex?: number }) => {
      const found = point && !paneIndex ? drawn.layer.at(point, 14) : undefined;
      if (found) picking.current(found);
    };
    drawn.chart.subscribeClick(pickUp);
    return () => drawn.chart.unsubscribeClick(pickUp);
  }, [drawn]);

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

  const signal = signals.find(({ index }) => index === reading);

  const placeAt = (spot: Spot, reach: number) => {
    if (!drawn) return null;
    const height = drawn.chart.panes()[0].getHeight();
    const y = Math.min(Math.max(spot.y, 0), height);
    const price = drawn.candles.coordinateToPrice(y);
    const beside = drawn.candles.coordinateToPrice(y + reach);
    const logical = drawn.chart.timeScale().coordinateToLogical(spot.x);
    if (price === null || beside === null || logical === null) return null;
    const index = Math.min(Math.max(Math.round(logical), 0), last);
    const candle = candles[index];
    const place = { time: candle.time, price: snapped(price, candle, Math.abs(price - beside)) };
    drawn.chart.setCrosshairPosition(
      place.price,
      at(candle.time),
      line ? drawn.line : drawn.candles,
    );
    setPicked(index);
    return { index, place };
  };

  /** Puts a tool's next point on the candle picked with the keyboard. */
  const placeByKey = () => {
    if (!tool) return;
    const place = { time: read.time, price: read.close };
    if (draft && TOOLS[tool].places === 2) {
      drawings.put({ ...draft, places: [draft.places[0], place] });
      setDraft(null);
    } else if (TOOLS[tool].places === 1) {
      drawings.put({ id: crypto.randomUUID(), tool, places: [place] });
    } else setDraft({ id: crypto.randomUUID(), tool, places: [place, place] });
  };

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
    if (event.key === "Enter" && tool) placeByKey();
    else if (event.key === "Escape" && (tool || selected)) {
      // Before it leaves the full screen
      event.stopPropagation();
      setDraft(null);
      drawings.pick(null);
    } else if ((event.key === "Delete" || event.key === "Backspace") && selected) {
      drawings.remove(selected);
    } else if (event.key === "+" || event.key === "=") zoom(1 / ZOOM);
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

  const rest = () => {
    drawn?.chart.clearCrosshairPosition();
    setPicked(null);
  };

  const change = percent(read.open, read.close);
  return (
    <div
      className={classes.chart}
      data-full={full || undefined}
      data-loading={loading || undefined}
      style={
        { "--under": studies.filter(({ name: each }) => study(each).under).length } as CSSProperties
      }
    >
      <div className={classes.reading}>
        <div aria-hidden className={classes.readout}>
          <span>{moment(read.time, daily)}</span>
          {(["open", "high", "low", "close"] as const).map((part) => (
            <span key={part}>
              {part[0].toUpperCase()} <b>{read[part].toFixed(2)}</b>
            </span>
          ))}
          <b data-tone={change.change < 0 ? "loss" : "gain"}>{change.text}</b>
        </div>
        {studies.length ? (
          <ul aria-label="Drawn on the chart" className={classes.legend}>
            {studies.flatMap(({ lines }) =>
              lines.map(({ id, name: label, color, dashed, bars, values }) => {
                const value = values[reading] ?? null;
                const text =
                  value === null
                    ? "–"
                    : id === "volume"
                      ? volumeText.format(value)
                      : value.toFixed(2);
                return (
                  <li
                    data-bars={bars || undefined}
                    data-dashed={dashed || undefined}
                    key={id}
                    style={{ "--line": COLOR_OF[color] } as CSSProperties}
                  >
                    {label} <b>{text}</b>
                  </li>
                );
              }),
            )}
          </ul>
        ) : null}
      </div>
      {failed ? (
        <Text role="alert" size="sm">
          The chart didn’t load. Reload the page to try again.
        </Text>
      ) : null}
      <div className={classes.stage}>
        <div
          aria-label={`${name} price`}
          aria-valuemax={last}
          aria-valuemin={0}
          aria-valuenow={reading}
          aria-valuetext={`${moment(read.time, daily)}, ${dollars(read.close)}${signal ? `, ${NAMES[signal.side]} signal` : ""}`}
          className={classes.plot}
          onBlur={() => {
            setFocused(null);
            rest();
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
        {drawn && (tool || selected) ? (
          <DrawingSurface
            candles={candles}
            draft={draft}
            drawings={drawings}
            key={tool}
            layer={drawn.layer}
            length={length}
            onDraft={setDraft}
            onRest={rest}
            placeAt={placeAt}
          />
        ) : null}
      </div>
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
