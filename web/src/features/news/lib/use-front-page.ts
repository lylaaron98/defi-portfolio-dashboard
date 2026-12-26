import type { Side } from "@/features/dashboard/lib/navigation";
import { useMemo, useState } from "react";
import type { Past } from "./bluesky";
import { frontPage } from "./front-page";
import type { Release } from "./types";

/** How often the front page is picked again. Sooner would move a story while someone reaches for it. */
const EVERY = 5 * 60_000;

interface Asked {
  releases: Release[];
  now?: number;
  side: Side | null;
  past: Past | null;
  /** Changes when something else should be on it at once, such as after an outlet is switched off. */
  choice: string;
  /** Someone paused it, or is reading further down. */
  hold: boolean;
}

/**
 * The front page. It stays as it is for a few minutes at a time, and then it's picked again from everything that has
 * come. Something its writer deleted goes at once.
 */
export function useFrontPage({ releases, now, side, past, choice, hold }: Asked) {
  const since = past?.loadedTo("all") ?? -Infinity;
  const saidSince = past?.loadedTo("officials") ?? -Infinity;
  // The first posts all come together, a moment after the page opens
  const key = `${side} ${choice} ${since > -Infinity} ${releases.length > 0}`;
  const pick = () => ({
    key,
    now,
    since,
    saidSince,
    ids: new Set(releases.map(({ id }) => id)),
  });
  const [picked, setPicked] = useState(pick);
  const due = !hold && (now ?? 0) - (picked.now ?? 0) >= EVERY;
  if (picked.key !== key || due) setPicked(pick());

  return useMemo(
    () =>
      frontPage(
        releases.filter(({ id }) => picked.ids.has(id)),
        { ...picked, side: side ?? "stocks" },
      ),
    [releases, picked, side],
  );
}
