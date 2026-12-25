import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let watched = false;

/** Stands in for Next's own, which only follows the address inside a running app. */
export function useSearchParams() {
  const text = useSyncExternalStore(
    (listener) => {
      if (!watched) {
        watched = true;
        const push = window.history.pushState.bind(window.history);
        window.history.pushState = (...asked) => {
          push(...asked);
          listeners.forEach((each) => each());
        };
      }
      listeners.add(listener);
      window.addEventListener("popstate", listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("popstate", listener);
      };
    },
    () => window.location.search,
  );
  return new URLSearchParams(text);
}
