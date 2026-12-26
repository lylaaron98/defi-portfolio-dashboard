"use client";

import dynamic from "next/dynamic";
import { createContext, type ReactNode, useContext, useState } from "react";
import type { Notice } from "../hooks/use-watch";
import type { Board } from "../lib/board";

export interface Signals {
  /** Null until they've been read. */
  board: Board | null;
  /** Why they can't be read. */
  problem?: string;
  again: () => void;
  /** Removes monitors that can't be opened any more. */
  startAgain: () => void;
  /** Why no price is arriving. */
  stopped?: string;
  /** Why what happened isn't being saved. */
  lost: string | null;
  /** True while something is trading. */
  moving: boolean;
  notices: Notice[];
  dismiss: () => void;
}

const STARTING: Signals = {
  board: null,
  again: () => {},
  startAgain: () => {},
  lost: null,
  moving: false,
  notices: [],
  dismiss: () => {},
};

// Every page has this around it, so the code that checks is only fetched where there's something to check
const Watcher = dynamic(() => import("./watcher").then(({ Watcher: found }) => found), {
  ssr: false,
});

const Context = createContext<Signals | null>(null);

/** Null where nothing is being checked: in the demo, or without a source of live prices. */
export const useSignals = () => useContext(Context);

/**
 * Checks someone's own monitors on every page. `watching` is only true in their real account, with
 * their own source connected.
 */
export function SignalsProvider({
  watching,
  children,
}: {
  watching: boolean;
  children: ReactNode;
}) {
  const [found, setFound] = useState(STARTING);
  return (
    <Context value={watching ? found : null}>
      {watching ? <Watcher onChange={setFound} /> : null}
      {children}
    </Context>
  );
}
