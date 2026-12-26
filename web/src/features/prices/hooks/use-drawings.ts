import { useState } from "react";
import { type Drawing, drawings, type Tool } from "../lib/drawings";

const NONE: Drawing[] = [];
const MOST_STEPS = 50;

/** What's drawn on one share, the tool in hand, and the steps that can be undone. */
export function useDrawings(symbol: string) {
  const all = drawings.use();
  const list = all[symbol] ?? NONE;
  const [before, setBefore] = useState<{ symbol: string; lists: Drawing[][] }>({
    symbol,
    lists: [],
  });
  const [tool, setTool] = useState<Tool | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const steps = before.symbol === symbol ? before.lists : [];

  const save = (next: Drawing[]) => drawings.save({ ...drawings.current(), [symbol]: next });
  const change = (next: Drawing[]) => {
    setBefore({ symbol, lists: [...steps, list].slice(-MOST_STEPS) });
    save(next);
  };

  return {
    list,
    tool,
    /** Null once it's gone, such as after an undo. */
    selected: list.some(({ id }) => id === selected) ? selected : null,
    pick: (next: Tool | null) => {
      setTool(next);
      setSelected(null);
    },
    select: setSelected,
    /** Adds a drawing, or puts a moved one in its place. */
    put: (drawing: Drawing) => {
      const known = list.some(({ id }) => id === drawing.id);
      change(
        known ? list.map((each) => (each.id === drawing.id ? drawing : each)) : [...list, drawing],
      );
      setTool(null);
      setSelected(drawing.id);
    },
    remove: (id: string) => change(list.filter((each) => each.id !== id)),
    clear: () => change([]),
    undo: steps.length
      ? () => {
          save(steps[steps.length - 1]);
          setBefore({ symbol, lists: steps.slice(0, -1) });
        }
      : undefined,
  };
}
export type Drawings = ReturnType<typeof useDrawings>;
