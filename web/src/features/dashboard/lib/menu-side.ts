"use client";

import { type Side, sideOf } from "@/features/dashboard/lib/navigation";
import { useEffect, useSyncExternalStore } from "react";

const MENU_SIDE_KEY = "menu-side";

// Kept here too, because storage can be switched off
let last: Side | undefined;

function read(): Side {
  if (last) return last;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(MENU_SIDE_KEY);
  } catch {
    // The menu starts on its usual side
  }
  last = saved === "crypto" ? "crypto" : "stocks";
  return last;
}

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Changes the side without leaving the page, for one that shows something else on each. */
export function chooseSide(side: Side) {
  last = side;
  try {
    localStorage.setItem(MENU_SIDE_KEY, side);
  } catch {
    // It still works until the page is closed
  }
  listeners.forEach((listener) => listener());
}

/**
 * Which side of the menu to show. A page on one side decides it, and a page on both keeps the side
 * you came from. Null means that isn't known yet, because the server can't see what was saved.
 */
export function useMenuSide(page: string): Side | null {
  const own = sideOf(page);
  const saved = useSyncExternalStore<Side | null>(subscribe, read, () => null);

  useEffect(() => {
    if (own) chooseSide(own);
  }, [own]);

  return own ?? saved;
}
