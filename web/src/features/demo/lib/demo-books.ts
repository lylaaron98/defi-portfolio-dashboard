"use client";

/*
 * What the demo account holds, apart from the owner's own figures and under other names. Holdings and
 * tests are two books, so that changing one leaves the other at its start. Its monitors are apart too.
 */
import { bookAt, type Figures } from "@/features/own-figures/lib/figures";
import { demoMonitors } from "@/features/signals/lib/demo";
import { useSyncExternalStore } from "react";

const HOLDINGS = "demo-holdings";
const TESTS = "demo-tests";

export const demoHoldings = (start: Figures) => bookAt(HOLDINGS, start);
export const demoTests = bookAt(TESTS);

// Only for asking whether anything is saved, and for the reset
const books = [bookAt(HOLDINGS), demoTests];

/** Puts the demo back to how it started. It only knows the demo's own books. */
export const resetDemo = () =>
  [...books.map((book) => book.removeAll()), demoMonitors.forget()].every(Boolean);

const changed = () => books.some((book) => book.savedText() !== null) || demoMonitors.changed();

const listen = (listener: () => void) => {
  const leave = [books[0].listen(listener), demoMonitors.listen(listener)];
  return () => leave.forEach((each) => each());
};

export const useDemoChanged = () => useSyncExternalStore(listen, changed, () => false);
