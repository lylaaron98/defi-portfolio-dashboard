"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Asks the server for the page again every so often, while it's being looked at. Null never asks. With
 * `told`, the engine also says when something new is stored, so it shows without waiting for the next turn.
 */
export function useRefresh(every: number | null, told: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (every === null) return;
    const look = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(look, every);
    // Someone coming back to the page shouldn't have to wait for the next turn either
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [every, router]);

  useEffect(() => {
    if (!told) return;
    // It connects again by itself. Until then the turns above still find what's new
    const stream = new EventSource("/api/news/live");
    stream.addEventListener("changed", () => {
      if (document.visibilityState === "visible") router.refresh();
    });
    return () => stream.close();
  }, [told, router]);
}
