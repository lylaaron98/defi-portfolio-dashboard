import type {
  IChartApi,
  IPrimitivePaneRenderer,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { Candle } from "./candles";
import { distance, type Drawing, placeOf, RETRACES, retraced, type Spot } from "./drawings";

interface Shown {
  drawings: Drawing[];
  /** The one with handles, which can be moved. */
  selected: string | null;
  candles: Candle[];
  /** How long each candle lasts, in seconds. */
  length: number;
  color: string;
  text: string;
  surface: string;
}

interface Stroke {
  from: Spot;
  to: Spot;
  label?: string;
  faint?: boolean;
}

const NO_LABELS: ISeriesPrimitiveAxisView[] = [];
const HANDLE = 6;
/** Where a price line's handle goes when its candle isn't loaded. */
const EDGE = 40;

/** Draws the owner's lines on the chart's own canvas, so they move with the prices. */
export class DrawingLayer {
  private shown: Shown | null = null;
  private labels: ISeriesPrimitiveAxisView[] = [];
  private updates = new Set<() => void>();

  /** A hidden series draws nothing, so each way of drawing prices gets its own. */
  constructor(
    private readonly chart: IChartApi,
    private readonly series: ISeriesApi<SeriesType>,
    all: ISeriesApi<SeriesType>[],
  ) {
    all.forEach((each, index) => each.attachPrimitive(this.primitive(index === 0)));
  }

  show(shown: Shown) {
    this.shown = shown;
    this.labels = shown.drawings
      .filter(({ tool }) => tool === "level")
      .map(({ places: [{ price }] }) => ({
        coordinate: () => this.series.priceToCoordinate(price) ?? -100,
        text: () => price.toFixed(2),
        textColor: () => shown.surface,
        backColor: () => shown.color,
      }));
    this.updates.forEach((update) => update());
  }

  /** The drawing at a spot, with the last drawn first. */
  at(spot: Spot, reach: number) {
    return this.shown?.drawings.findLast((drawing) =>
      this.strokes(drawing).some(({ from, to }) => distance(spot, from, to) <= reach),
    )?.id;
  }

  /** Which of a drawing's points is at a spot, or -1. */
  handleAt(drawing: Drawing, spot: Spot, reach: number) {
    return this.spots(drawing).findIndex(
      (each) => each !== null && Math.hypot(each.x - spot.x, each.y - spot.y) <= reach,
    );
  }

  /** Even a hidden series writes on the price scale, so only one of them does. */
  private primitive(labelled: boolean): ISeriesPrimitive<Time> {
    const views = [
      {
        renderer: () => ({
          draw: (target: Parameters<IPrimitivePaneRenderer["draw"]>[0]) =>
            target.useMediaCoordinateSpace(({ context }) => this.paint(context)),
        }),
      },
    ];
    let update: (() => void) | null = null;
    return {
      attached: ({ requestUpdate }) => {
        update = requestUpdate;
        this.updates.add(requestUpdate);
      },
      detached: () => {
        if (update) this.updates.delete(update);
      },
      paneViews: () => views,
      priceAxisViews: () => (labelled ? this.labels : NO_LABELS),
    };
  }

  private get width() {
    return this.chart.timeScale().width();
  }

  private spots({ tool, places }: Drawing): (Spot | null)[] {
    const { candles, length } = this.shown!;
    return places.map(({ time, price }) => {
      const index = placeOf(time, candles, length);
      const y = this.series.priceToCoordinate(price);
      const x =
        index === null ? null : this.chart.timeScale().logicalToCoordinate(index as Logical);
      if (y === null) return null;
      // Lines across are the same wherever they start
      if (x === null)
        return tool === "level" ? { x: EDGE, y } : tool === "retrace" ? { x: 0, y } : null;
      return { x, y };
    });
  }

  private strokes(drawing: Drawing): Stroke[] {
    const [one, other] = this.spots(drawing);
    if (!one) return [];
    if (drawing.tool === "level") {
      return [{ from: { x: 0, y: one.y }, to: { x: this.width, y: one.y } }];
    }
    if (!other) return [];
    if (drawing.tool === "line") return [{ from: one, to: other }];
    if (drawing.tool === "ray") {
      const [from, through] = one.x <= other.x ? [one, other] : [other, one];
      if (from.x === through.x) return [{ from, to: through }];
      const x = Math.max(this.width, through.x);
      const slope = (through.y - from.y) / (through.x - from.x);
      return [{ from, to: { x, y: from.y + slope * (x - from.x) } }];
    }
    const start = Math.min(one.x, other.x);
    return [
      { from: one, to: other, faint: true },
      ...RETRACES.flatMap((part): Stroke[] => {
        const price = retraced(drawing.places, part);
        const y = this.series.priceToCoordinate(price);
        if (y === null) return [];
        const label = `${(part * 100).toFixed(1)}%  ${price.toFixed(2)}`;
        return [{ from: { x: start, y }, to: { x: this.width, y }, label }];
      }),
    ];
  }

  private paint(context: CanvasRenderingContext2D) {
    if (!this.shown) return;
    const { drawings, selected, color, text, surface } = this.shown;
    context.save();
    context.lineCap = "round";
    context.font = "11px sans-serif";
    for (const drawing of drawings) {
      const chosen = drawing.id === selected;
      context.strokeStyle = color;
      let written = -Infinity;
      for (const { from, to, label, faint } of this.strokes(drawing)) {
        context.globalAlpha = faint ? 0.5 : 1;
        context.setLineDash(faint ? [3, 4] : []);
        context.lineWidth = label ? 1 : chosen ? 2.5 : 2;
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
        // Levels close together would write over each other
        if (label && Math.abs(from.y - written) > 13) {
          written = from.y;
          context.fillStyle = text;
          context.fillText(label, Math.max(from.x, 0) + 4, from.y - 4);
        }
      }
      context.setLineDash([]);
      context.globalAlpha = 1;
      if (!chosen) continue;
      for (const spot of this.spots(drawing)) {
        if (!spot) continue;
        context.beginPath();
        context.arc(spot.x, spot.y, HANDLE, 0, 2 * Math.PI);
        context.fillStyle = surface;
        context.lineWidth = 2;
        context.fill();
        context.stroke();
      }
    }
    context.restore();
  }
}
