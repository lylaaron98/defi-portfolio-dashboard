import type { IChartApi, ISeriesApi, SeriesType, UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { type Candle, DAY } from "../lib/candles";
import { chartColors } from "../lib/chart-look";
import { type StudyLine, type StudyName, study } from "../lib/studies";

type Library = typeof import("lightweight-charts");

/** How much of the height the prices take, next to each chart under them. */
const PRICES = 3;
const FAINT = "66";
const VOLUME = "volume";

/** Draws calculations on the chart: some over the prices, and some in charts of their own under them. */
export function useStudySeries(
  chart: IChartApi | undefined,
  candles: Candle[],
  studies: { name: StudyName; lines: StudyLine[] }[],
  scheme: string,
) {
  const [library, setLibrary] = useState<Library | null>(null);
  const series = useRef(new Map<string, ISeriesApi<SeriesType>>());
  const names = studies.map(({ name }) => name).join(" ");

  useEffect(() => {
    // The chart has loaded it already
    if (chart) void import("lightweight-charts").then(setLibrary);
  }, [chart]);

  useEffect(() => {
    if (!chart || !library || !names) return;
    const colors = chartColors();
    const made = series.current;
    const chosen = (names.split(" ") as StudyName[]).map((name) => ({ name, ...study(name) }));
    let pane = 0;
    for (const { name, under } of chosen) {
      if (under) pane += 1;
      const quiet = {
        lastValueVisible: false,
        priceLineVisible: false,
        ...(under?.range && {
          autoscaleInfoProvider: () => ({
            priceRange: { minValue: under.range![0], maxValue: under.range![1] },
          }),
        }),
      };
      const lines = study(name).lines(NOTHING);
      lines.forEach(({ id, color, dashed, steps, bars }, index) => {
        const each: ISeriesApi<SeriesType> = bars
          ? chart.addSeries(
              library.HistogramSeries,
              { ...quiet, ...(name === VOLUME && { priceScaleId: VOLUME }) },
              under ? pane : 0,
            )
          : chart.addSeries(
              library.LineSeries,
              {
                ...quiet,
                color: colors.lines[color],
                crosshairMarkerVisible: false,
                lineStyle: dashed ? library.LineStyle.Dashed : library.LineStyle.Solid,
                lineType: steps ? library.LineType.WithSteps : library.LineType.Simple,
                lineWidth: color === "muted" ? 1 : 2,
              },
              under ? pane : 0,
            );
        made.set(id, each);
        if (index) return;
        under?.marks.forEach((price) =>
          each.createPriceLine({
            price,
            color: colors.cross,
            lineWidth: 1,
            lineStyle: library.LineStyle.Dotted,
            axisLabelVisible: false,
          }),
        );
      });
    }
    const volume = chosen.some(({ name }) => name === VOLUME);
    if (volume) chart.priceScale(VOLUME).applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    chart.priceScale("right").applyOptions({
      scaleMargins: { top: 0.12, bottom: volume ? 0.2 : 0.1 },
    });
    chart.applyOptions({
      layout: { panes: { separatorColor: colors.grid, enableResize: false } },
    });
    chart.panes().forEach((each, index) => each.setStretchFactor(index ? 1 : PRICES));
    return () => {
      const all = [...made.values()];
      made.clear();
      // Leaving the page removes the whole chart first
      if (chart.panes().length) all.forEach((each) => chart.removeSeries(each));
    };
  }, [chart, library, names, scheme]);

  useEffect(() => {
    if (!library) return;
    const colors = chartColors();
    for (const { id, bars, daily, values } of studies.flatMap(({ lines }) => lines)) {
      series.current.get(id)?.setData(
        candles.map(({ time, open, close }, index) => {
          const at = { time: time as UTCTimestamp };
          const value = values[index] ?? null;
          if (value === null) return at;
          if (bars) {
            const up = id === VOLUME ? close >= open : value >= 0;
            return { ...at, value, color: `${up ? colors.gain : colors.loss}${FAINT}` };
          }
          // The library joins a line over a gap, so its last point before one hides the join
          const next = candles[index + 1];
          const stops =
            next &&
            (values[index + 1] === null ||
              (daily && Math.floor(next.time / DAY) !== Math.floor(time / DAY)));
          return stops ? { ...at, value, color: "transparent" } : { ...at, value };
        }),
      );
    }
  }, [chart, library, candles, studies, scheme]);
}

/** Asking for a calculation of no prices gives its lines, so their look is known before any arrive. */
const NOTHING = { bars: [], candles: [], size: "1d", sessions: [] } as const satisfies {
  size: string;
  bars: [];
  candles: [];
  sessions: [];
};
