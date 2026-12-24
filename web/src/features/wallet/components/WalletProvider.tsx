"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DISCONNECTED, type WalletInfo } from "../types/wallet";

interface WalletContext {
  wallet: WalletInfo;
  /** A connection was asked for and hasn't been answered yet. */
  waiting: boolean;
  connect: () => void;
  disconnect: () => void;
  /** Fetches the wallet code early, when a press looks likely. */
  prepare: () => void;
}

const nothing = () => {};

const Wallet = createContext<WalletContext>({
  wallet: DISCONNECTED,
  waiting: false,
  connect: nothing,
  disconnect: nothing,
  prepare: nothing,
});

export const useWalletContext = () => useContext(Wallet);

const load = () => import("../lib/wallet-session");

/** wagmi keeps this while a wallet is connected, so the connection can come back after a reload. */
function wasConnected() {
  try {
    return localStorage.getItem("wagmi.recentConnectorId") !== null;
  } catch {
    return false;
  }
}

/**
 * Wallet code is the largest part of the app, and most visits never need it. It's only fetched when
 * someone is about to connect a wallet, or had one connected last time.
 */
export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<WalletInfo>(DISCONNECTED);
  const [waiting, setWaiting] = useState(false);
  const stop = useRef<(() => void) | undefined>(undefined);

  const open = useCallback(async () => {
    const session = await load();
    stop.current ??= session.watch(setWallet);
    return session;
  }, []);

  useEffect(() => {
    // If the last wallet can't be brought back, the page simply stays disconnected
    if (wasConnected())
      open()
        .then((session) => session.restore())
        .catch(nothing);
    return () => {
      stop.current?.();
      stop.current = undefined;
    };
  }, [open]);

  const value = useMemo<WalletContext>(
    () => ({
      wallet,
      waiting,
      connect: () => {
        setWaiting(true);
        // No wallet, a refusal or no network all leave the button ready for another try
        open()
          .then((session) => session.connect())
          .catch(nothing)
          .finally(() => setWaiting(false));
      },
      disconnect: () =>
        void open()
          .then((session) => session.disconnect())
          .catch(nothing),
      prepare: () => void load().catch(nothing),
    }),
    [wallet, waiting, open],
  );

  return <Wallet.Provider value={value}>{children}</Wallet.Provider>;
}
