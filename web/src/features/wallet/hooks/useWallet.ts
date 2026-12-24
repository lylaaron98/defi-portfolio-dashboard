"use client";

import { useWalletContext } from "../components/WalletProvider";
import type { WalletInfo } from "../types/wallet";

/** The wallet in use, or a disconnected one. */
export function useWallet(): WalletInfo {
  return useWalletContext().wallet;
}
