"use client";

import { MENU_PLACE_KEY } from "@/features/dashboard/lib/menu-place-script";
import { useSyncExternalStore } from "react";

// Where the menu sits on a wide screen. A narrow screen always has the dock.
export type MenuPlace = "open" | "rail" | "dock";

const listeners = new Set<() => void>();

function read(): MenuPlace {
  const saved = document.documentElement.dataset.menu;
  return saved === "rail" || saved === "dock" ? saved : "open";
}

export function setMenuPlace(place: MenuPlace) {
  document.documentElement.dataset.menu = place;
  try {
    localStorage.setItem(MENU_PLACE_KEY, place);
  } catch {
    // Storage can be switched off. The menu still moves, it just isn't remembered
  }
  listeners.forEach((listener) => listener());
}

export function useMenuPlace(): MenuPlace {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => "open",
  );
}
