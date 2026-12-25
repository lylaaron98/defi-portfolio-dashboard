"use client";

/* Shares someone picked to follow, for when their source has no watchlist to read. Kept in this browser. */
import { kept } from "@/lib/kept";
import { z } from "zod";
import { type Share, shareSchema } from "./shares";

const list = kept<Share[]>("own-watchlist", z.array(shareSchema), []);

export const useOwnList = list.use;

/** Adds a share to the list, or takes it off. */
export function keep(share: Share, on: boolean) {
  const left = list.current().filter(({ symbol }) => symbol !== share.symbol);
  list.save(on ? [...left, share] : left);
}
