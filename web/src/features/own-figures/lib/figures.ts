"use client";

/*
 * The owner's own figures. They're kept in this browser alone and never sent to the site, because
 * the site has no sign-in yet and anyone with its address can open it.
 */
import { totalOf } from "@/features/portfolio/lib/holdings";
import { useSyncExternalStore } from "react";
import { isKind, type Kind, KINDS, type Kinds } from "./fields";
import { holdingsFrom } from "./own-pages";

export type Kept<K extends Kind> = Kinds[K] & { id: string };

export interface Figures {
  holdings: Kept<"holdings">[];
  simulations: Kept<"simulations">[];
  trades: Kept<"trades">[];
  /** What the holdings came to at the end of each day they were changed. */
  totals: Record<string, number>;
}

export const KEY = "own-figures";
const VERSION = 1;
const NONE: Figures = { holdings: [], simulations: [], trades: [], totals: {} };

/** `figures` is null when something is saved but can't be read. It's then left alone, not replaced. */
interface State {
  figures: Figures | null;
}
const EMPTY: State = { figures: NONE };

/** Reads what was saved, or a backup file. Null when any part of it isn't right. */
export function figuresFrom(text: string): Figures | null {
  try {
    const saved = JSON.parse(text);
    if (saved?.version !== VERSION) return null;
    const whole = KINDS.every(
      (kind) =>
        Array.isArray(saved[kind]) &&
        saved[kind].every(
          (each: unknown) => isKind(kind, each) && typeof (each as Kept<Kind>).id === "string",
        ) &&
        new Set(saved[kind].map(({ id }: Kept<Kind>) => id)).size === saved[kind].length,
    );
    const totals = saved.totals;
    const days =
      typeof totals === "object" &&
      totals !== null &&
      Object.entries(totals).every(
        ([day, total]) => /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(total),
      );
    if (!whole || !days) return null;
    const { holdings, simulations, trades } = saved;
    return { holdings, simulations, trades, totals };
  } catch {
    return null;
  }
}

export const backupOf = (figures: Figures) => JSON.stringify({ version: VERSION, ...figures });

const listeners = new Set<() => void>();
let read: { text: string | null; state: State } = { text: null, state: EMPTY };

export const savedText = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

function current(): State {
  const text = savedText();
  if (text !== read.text) read = { text, state: text ? { figures: figuresFrom(text) } : EMPTY };
  return read.state;
}

function listen(listener: () => void) {
  const elsewhere = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  listeners.add(listener);
  // Another tab changed them
  window.addEventListener("storage", elsewhere);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", elsewhere);
  };
}

export const useFigures = (): Figures | null =>
  useSyncExternalStore(listen, current, () => EMPTY).figures;

/** Today where this device is. */
export function today(now = new Date()) {
  const two = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Each of these gives false when the browser wouldn't save it. Nothing has changed then. */
function save(figures: Figures): boolean {
  try {
    localStorage.setItem(KEY, backupOf(figures));
  } catch {
    return false;
  }
  // Asks the browser not to clear this when it runs low on space. It may say no
  void navigator.storage?.persist?.().catch(() => {});
  listeners.forEach((listener) => listener());
  return true;
}

function change(kind: Kind, edit: (figures: Figures) => Partial<Figures>): boolean {
  // Read again first, so that a change made in another tab isn't lost
  const { figures } = current();
  if (!figures) return false;
  const next = { ...figures, ...edit(figures) };
  if (kind === "holdings") {
    next.totals = next.holdings.length
      ? { ...next.totals, [today()]: totalOf(holdingsFrom(next.holdings)) }
      : {};
  }
  return save(next);
}

export const sameName = (one: string, other: string) =>
  one.trim().toLowerCase() === other.trim().toLowerCase();

const withId = <K extends Kind>(value: Kinds[K]): Kept<K> => ({
  ...value,
  id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
});

/** Adds some, or puts them in place of all there were. A simulation of the same name is updated. */
export function add<K extends Kind>(kind: K, values: Kinds[K][], instead = false): boolean {
  return change(kind, (figures) => {
    const before = (instead ? [] : figures[kind]) as unknown as Kept<K>[];
    if (kind !== "simulations") return { [kind]: [...before, ...values.map(withId)] };
    const all = [...before] as unknown as Kept<"simulations">[];
    for (const value of values as Kinds["simulations"][]) {
      const at = all.findIndex(({ name }) => sameName(name, value.name));
      if (at < 0) all.push(withId<"simulations">(value));
      else all[at] = { ...value, id: all[at].id };
    }
    return { simulations: all };
  });
}

export function update<K extends Kind>(kind: K, id: string, value: Kinds[K]): boolean {
  return change(kind, (figures) => {
    const all = (figures[kind] as unknown as Kept<K>[]).map((each) =>
      each.id === id ? { ...value, id } : each,
    );
    if (kind !== "simulations") return { [kind]: all };
    // Its trades follow it to its new name
    const old = figures.simulations.find((each) => each.id === id);
    const { name } = value as Kinds["simulations"];
    return {
      [kind]: all,
      trades: figures.trades.map((trade) =>
        old && sameName(trade.simulation, old.name) ? { ...trade, simulation: name } : trade,
      ),
    };
  });
}

/** Removing a simulation removes its trades too. */
export function remove(kind: Kind, id: string): boolean {
  return change(kind, (figures) => {
    const left = { [kind]: figures[kind].filter((each) => each.id !== id) };
    const gone = kind === "simulations" && figures.simulations.find((each) => each.id === id);
    return gone
      ? { ...left, trades: figures.trades.filter((each) => !sameName(each.simulation, gone.name)) }
      : left;
  });
}

/** Puts a backup in place of everything saved here. */
export const restore = (figures: Figures) => save(figures);

export function removeAll(): boolean {
  try {
    localStorage.removeItem(KEY);
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}
