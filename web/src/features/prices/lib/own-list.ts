"use client";

/* Shares someone picked to follow here, apart from the watchlists at their source. Kept in this browser. */
import { kept } from "@/lib/kept";
import { z } from "zod";
import { type Share, shareSchema } from "./shares";

const list = kept<Share[]>("own-watchlist", z.array(shareSchema), []);

export const useOwnList = list.use;

/** Adds a share to the list, or takes it off. False when it ends with the page. */
export function keep(share: Share, on: boolean): boolean {
  const left = list.current().filter(({ symbol }) => symbol !== share.symbol);
  return list.save(on ? [...left, share] : left);
}
