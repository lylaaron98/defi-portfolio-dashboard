"use client";

import { MENU_PLACE_KEY } from "@/features/dashboard/lib/menu-place-script";
import { prefersStill } from "@/lib/motion/tween";
import { useSyncExternalStore } from "react";

// Where the menu sits on a wide screen. A narrow screen always has the dock.
export type MenuPlace = "open" | "rail" | "dock";

const listeners = new Set<() => void>();

function read(): MenuPlace {
  const saved = document.documentElement.dataset.menu;
  return saved === "rail" || saved === "dock" ? saved : "open";
}

/**
 * Lays the page out once in its new place, then slides it there. Changing its width a little for
 * every frame would mean laying the whole page out again each time.
 */
function slidePage(move: () => void) {
  const page = document.getElementById("content");
  const edge = () => (page ? parseFloat(getComputedStyle(page).paddingInlineStart) : 0);
  const before = edge();
  move();
  const distance = before - edge();
  if (!distance || prefersStill()) return;
  page?.animate?.([{ transform: `translateX(${distance}px)` }, { transform: "none" }], {
    duration: 440,
    easing: "cubic-bezier(0.32, 0.72, 0, 1)",
  });
}

export function setMenuPlace(place: MenuPlace) {
  slidePage(() => {
    document.documentElement.dataset.menu = place;
  });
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
