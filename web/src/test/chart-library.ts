type Shown = { from: number; to: number };

/**
 * Stands in for the chart library, which needs a real canvas to draw on. It only notes what it's asked,
 * and the browser checks look at the drawing. Use it with
 * `vi.mock("lightweight-charts", async () => (await import("@/test/chart-library")).library)`.
 */
export const drawing = {
  shown: { from: 0, to: 100 } as Shown,
  prices: [] as { time: number }[],
  moved: (() => {}) as (range: Shown) => void,
  /** Where a strategy's rule was met. */
  marks: [] as { time: number; position: string }[],
  /** How many sets of prices, lines and bars are on the chart. */
  added: 0,
};

const series = () => ({
  applyOptions: () => {},
  attachPrimitive: () => {},
  coordinateToPrice: (y: number) => 200 - y,
  createPriceLine: () => ({}),
  removePriceLine: () => {},
  setData: (prices: { time: number }[]) => {
    if (prices.length) drawing.prices = prices;
  },
});
const pane = { getHeight: () => 200, setStretchFactor: () => {} };
const scale = {
  coordinateToLogical: (x: number) => x,
  logicalToCoordinate: (index: number) => index,
  width: () => 100,
  getVisibleLogicalRange: () => drawing.shown,
  setVisibleLogicalRange: (range: { from: number; to: number }) => {
    drawing.shown = range;
    drawing.moved(range);
  },
  subscribeVisibleLogicalRangeChange: (tell: typeof drawing.moved) => {
    drawing.moved = tell;
  },
};
export const library = {
  AreaSeries: {},
  CandlestickSeries: {},
  CrosshairMode: {},
  HistogramSeries: {},
  LineSeries: {},
  LineStyle: {},
  LineType: {},
  PriceLineSource: {},
  createSeriesMarkers: () => ({
    setMarkers: (marks: typeof drawing.marks) => {
      drawing.marks = marks;
    },
  }),
  createChart: () => ({
    addSeries: () => {
      drawing.added += 1;
      return series();
    },
    applyOptions: () => {},
    clearCrosshairPosition: () => {},
    panes: () => [pane],
    priceScale: series,
    remove: () => {},
    removeSeries: () => {
      drawing.added -= 1;
    },
    setCrosshairPosition: () => {},
    subscribeClick: () => {},
    subscribeCrosshairMove: () => {},
    timeScale: () => scale,
    unsubscribeClick: () => {},
  }),
};
