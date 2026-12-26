"use client";

import { toneOf } from "@/lib/format";
import { tween } from "@/lib/motion/tween";
import { UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconPlayerPauseFilled, IconPlayerPlayFilled } from "@tabler/icons-react";
import { type CSSProperties, memo, useEffect, useRef, useState } from "react";
import { useTicker } from "../hooks/use-ticker";
import { dollars, percent } from "../lib/chart-data";
import { COIN_NAMES, isCoin } from "../lib/coins";
import type { Tick } from "../lib/ticker";
import classes from "./price-ticker.module.css";

/** Enough to fill the widest screens, however few shares there are. */
const FILLS = 24;
const SECONDS_EACH = 4.5;

const Item = memo(function Item({ symbol, price, before }: Tick) {
  const [seen, setSeen] = useState<{ price: number | null; went?: "up" | "down" }>({ price });
  if (price !== seen.price) {
    const compared = price !== null && seen.price !== null;
    setSeen({ price, went: compared ? (price > seen.price! ? "up" : "down") : undefined });
  }
  const change = price && before ? percent(before, price) : null;
  return (
    <li className={classes.item}>
      <span className={classes.symbol} translate="no">
        {isCoin(symbol) ? COIN_NAMES[symbol] : symbol}
      </span>
      {/* A new price is a new element, so it moves in each time */}
      <span className={classes.price} data-went={seen.went} key={price}>
        {price === null ? "–" : dollars(price)}
      </span>
      {change ? (
        <span className={classes.change} data-tone={toneOf(change.change)}>
          {change.text}
        </span>
      ) : null}
    </li>
  );
});

/** Slows to a stop and picks up again, rather than halting. */
function useEasedStop(still: boolean) {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const running = track.current?.getAnimations?.()[0];
    if (!running) return;
    const from = running.playbackRate;
    const to = still ? 0 : 1;
    return tween(500, (part) => running.updatePlaybackRate(from + (to - from) * part));
  }, [still]);
  return track;
}

function Track({ ticks, still }: { ticks: Tick[]; still: boolean }) {
  const track = useEasedStop(still);
  const copies = 1 + Math.ceil(FILLS / ticks.length);
  return (
    <div
      className={classes.track}
      ref={track}
      style={{ "--copies": copies, "--round": `${ticks.length * SECONDS_EACH}s` } as CSSProperties}
    >
      {Array.from({ length: copies }, (_, copy) => (
        // The rest only keep the loop unbroken
        <ul
          aria-hidden={copy > 0 || undefined}
          aria-label={copy ? undefined : "Prices, with the change since the last close"}
          className={classes.list}
          key={copy}
        >
          {ticks.map((tick) => (
            <Item key={tick.symbol} {...tick} />
          ))}
        </ul>
      ))}
    </div>
  );
}

function Bar({ connected }: { connected: boolean }) {
  const { ticks, problem, tryAgain, label, moving, still, setStill } = useTicker(connected);
  const [over, setOver] = useState(false);

  if (problem) {
    return (
      <div className={classes.bar}>
        <span className={classes.problem} title={problem}>
          {problem}
        </span>
        <UnstyledButton className={classes.tag} onClick={tryAgain}>
          Try again
        </UnstyledButton>
      </div>
    );
  }
  const Icon = still ? IconPlayerPlayFilled : IconPlayerPauseFilled;
  return (
    <div className={classes.bar}>
      <UnstyledButton
        aria-label={`${label} prices. ${still ? "Start" : "Stop"} the moving prices`}
        className={classes.tag}
        data-moving={moving || undefined}
        data-still={still || undefined}
        onClick={() => setStill(!still)}
        title={still ? "Start the moving prices" : "Stop the moving prices"}
      >
        <span aria-hidden className={classes.sign}>
          <span className={classes.light} />
          <Icon className={classes.icon} size={12} />
        </span>
        {label}
      </UnstyledButton>
      <div
        className={classes.window}
        onPointerEnter={() => setOver(true)}
        onPointerLeave={() => setOver(false)}
      >
        {ticks.length ? <Track still={still || over} ticks={ticks} /> : null}
      </div>
    </div>
  );
}

/**
 * Prices moving past in the top bar. A narrow screen has no room for it, so nothing is asked for there.
 * `connected` means this visitor's own source can be asked for prices.
 */
export function PriceTicker({ connected }: { connected: boolean }) {
  return useMediaQuery("(min-width: 62rem)") ? <Bar connected={connected} /> : null;
}
