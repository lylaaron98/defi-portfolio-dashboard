"use client";

import { type PointerEvent, useEffect, useRef } from "react";
import type { Candle } from "../lib/candles";
import type { DrawingLayer } from "../lib/drawing-layer";
import { type Drawing, type Place, placeOf, type Spot, TOOLS } from "../lib/drawings";
import type { Drawings } from "../hooks/use-drawings";
import classes from "./candle-chart.module.css";

/** A finger covers more than a mouse does. */
const reachOf = ({ pointerType }: PointerEvent) => (pointerType === "mouse" ? 9 : 22);
/** Further than this is a drag and not a tap. */
const TAP = 8;

interface Held {
  from: Spot;
  /** What was picked up: one point, or -1 for all of it. */
  handle?: number;
  drawing?: Drawing;
  /** The second point is still to come after a tap. */
  first?: boolean;
}

/**
 * Lies over the chart while a tool is in hand or a drawing is picked, so a finger draws in place of
 * moving the chart. `placeAt` turns a spot into a candle and a price.
 */
export function DrawingSurface({
  drawings,
  layer,
  draft,
  candles,
  length,
  onDraft,
  onRest,
  placeAt,
}: {
  drawings: Drawings;
  layer: DrawingLayer;
  /** What's being drawn or moved, before it's kept. */
  draft: Drawing | null;
  candles: Candle[];
  /** How long each candle lasts, in seconds. */
  length: number;
  onDraft: (draft: Drawing | null) => void;
  /** Called when nothing is being placed any more. */
  onRest: () => void;
  placeAt: (spot: Spot, reach: number) => { index: number; place: Place } | null;
}) {
  const held = useRef<Held | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const { tool, selected, list } = drawings;

  // Without this, Chrome can ignore the first tap on a button after something is drawn
  useEffect(() => {
    const hold = (event: TouchEvent) => event.preventDefault();
    const shown = surface.current;
    shown?.addEventListener("touchstart", hold, { passive: false });
    return () => shown?.removeEventListener("touchstart", hold);
  }, []);

  const spotOf = ({ clientX, clientY, currentTarget }: PointerEvent): Spot => {
    const { left, top } = currentTarget.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };

  const moved = (event: PointerEvent, spot: Spot): Drawing | null => {
    const now = placeAt(spot, tool ? reachOf(event) / 2 : 6);
    if (!now) return null;
    if (tool) {
      if (!draft) return null;
      const places = TOOLS[tool].places === 1 ? [now.place] : [draft.places[0], now.place];
      return { ...draft, places };
    }
    const { drawing, handle = -1, from } = held.current ?? {};
    if (!drawing || !from) return null;
    if (handle >= 0) {
      const places = drawing.places.map((each, index) => (index === handle ? now.place : each));
      return { ...drawing, places };
    }
    const start = placeAt(from, 0);
    const end = placeAt(spot, 0);
    if (!start || !end) return null;
    const rise = end.place.price - start.place.price;
    const by = end.index - start.index;
    const indexes = drawing.places.map(({ time }) => placeOf(time, candles, length));
    // It keeps its shape, so it stops where the candles do
    const to = indexes.map((index) => (index === null ? undefined : candles[index + by]?.time));
    const fits = by !== 0 && to.every((time) => time !== undefined);
    return {
      ...drawing,
      places: drawing.places.map(({ time, price }, index) => ({
        time: fits ? to[index]! : time,
        price: Math.round((price + rise) * 100) / 100,
      })),
    };
  };

  return (
    <div
      className={classes.surface}
      ref={surface}
      data-moving={!tool || undefined}
      onPointerCancel={() => {
        held.current = null;
        onDraft(null);
        onRest();
      }}
      onPointerDown={(event) => {
        if (!event.isPrimary) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const spot = spotOf(event);
        if (tool) {
          const now = placeAt(spot, reachOf(event) / 2);
          if (!now) return;
          held.current = { from: spot, first: !draft };
          if (draft) onDraft(moved(event, spot));
          else {
            const places = TOOLS[tool].places === 1 ? [now.place] : [now.place, now.place];
            onDraft({ id: crypto.randomUUID(), tool, places });
          }
          return;
        }
        const drawing = list.find(({ id }) => id === selected);
        const handle = drawing ? layer.handleAt(drawing, spot, reachOf(event)) : -1;
        if (drawing && (handle >= 0 || layer.at(spot, reachOf(event)) === selected)) {
          held.current = { from: spot, handle, drawing };
        } else drawings.select(layer.at(spot, reachOf(event)) ?? null);
      }}
      onPointerMove={(event) => {
        // A mouse shows the line before its second click
        if (!held.current && !(tool && draft)) return;
        const next = moved(event, spotOf(event));
        if (next) onDraft(next);
      }}
      onPointerUp={(event) => {
        const { from, first } = held.current ?? {};
        if (!from) return;
        const spot = spotOf(event);
        const tapped = Math.hypot(spot.x - from.x, spot.y - from.y) <= TAP;
        const next = moved(event, spot);
        held.current = null;
        onRest();
        if (tool && TOOLS[tool].places === 2 && first && tapped) return;
        onDraft(null);
        if (next && (tool || !tapped)) drawings.put(next);
      }}
    />
  );
}
