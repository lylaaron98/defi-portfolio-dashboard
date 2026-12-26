"use client";

import { percent } from "@/features/prices/lib/chart-data";
import type { LivePrices } from "@/features/prices/hooks/use-live-prices";
import { createContext, use } from "react";
import { symbolOf } from "../lib/areas";
import classes from "./front-page.module.css";

/** Prices from this admin's own source, or none. They're only shown beside a name, and never say the news moved one. */
export const SharePrices = createContext<LivePrices["prices"]>({});

/** One name or topic, with how far its price is from the last close where that's known. */
export function ShareTag({ name, short = false }: { name: string; short?: boolean }) {
  const prices = use(SharePrices);
  const symbol = symbolOf(name);
  const { last, before } = (symbol && prices[symbol]?.quote) || {};
  const moved = last && before ? percent(before, last) : null;
  const text = short && symbol ? symbol.replace("-USD", "") : name;
  return (
    <span className={classes.tag} title={text === name ? undefined : name}>
      {text}
      {moved ? (
        <span data-up={moved.change > 0 || undefined} data-down={moved.change < 0 || undefined}>
          {moved.change ? <i aria-hidden>{moved.change > 0 ? "▲" : "▼"}</i> : null} {moved.text}
        </span>
      ) : null}
    </span>
  );
}

/** The shares and coins something names, or nothing when it names none. */
export function ShareTags({ why = [], most = 2 }: { why?: string[]; most?: number }) {
  const named = why.filter(symbolOf).slice(0, most);
  return named.length ? (
    <span className={classes.tags}>
      {named.map((name) => (
        <ShareTag key={name} name={name} short />
      ))}
    </span>
  ) : null;
}
