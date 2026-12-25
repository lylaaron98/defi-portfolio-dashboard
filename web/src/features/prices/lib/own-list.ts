"use client";

/* Shares someone picked to follow, for when their source has no watchlist to read. Kept in this browser. */
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { type Share, shareSchema } from "./shares";

const KEY = "own-watchlist";
const NONE: Share[] = [];
const listeners = new Set<() => void>();
let read: { text: string | null; shares: Share[] } = { text: null, shares: NONE };

function sharesFrom(text: string): Share[] {
  try {
    return z.array(shareSchema).parse(JSON.parse(text));
  } catch {
    return NONE;
  }
}

function current(): Share[] {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    // Storage is switched off, so the list lasts until the page is closed
    return read.shares;
  }
  if (text !== read.text) read = { text, shares: text ? sharesFrom(text) : NONE };
  return read.shares;
}

function listen(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export const useOwnList = () => useSyncExternalStore(listen, current, () => NONE);

/** Adds a share to the list, or takes it off. */
export function keep(share: Share, on: boolean) {
  const left = current().filter(({ symbol }) => symbol !== share.symbol);
  const shares = on ? [...left, share] : left;
  const text = JSON.stringify(shares);
  try {
    localStorage.setItem(KEY, text);
    read = { text, shares };
  } catch {
    read = { ...read, shares };
  }
  listeners.forEach((listener) => listener());
}
