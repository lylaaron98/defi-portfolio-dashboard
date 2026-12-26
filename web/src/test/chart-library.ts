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
};

const series = () => ({
  applyOptions: () => {},
  createPriceLine: () => ({}),
  removePriceLine: () => {},
  setData: (prices: { time: number }[]) => {
    if (prices.length) drawing.prices = prices;
  },
});
const scale = {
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
  LineSeries: {},
  LineStyle: {},
  PriceLineSource: {},
  createChart: () => ({
    addSeries: series,
    applyOptions: () => {},
    clearCrosshairPosition: () => {},
    priceScale: series,
    remove: () => {},
    setCrosshairPosition: () => {},
    subscribeCrosshairMove: () => {},
    timeScale: () => scale,
  }),
};
