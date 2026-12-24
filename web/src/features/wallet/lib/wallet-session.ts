import { wagmiConfig } from "@/lib/web3/connectors";
import {
  connect as connectWith,
  disconnect as disconnectFrom,
  getAccount,
  getChainId,
  reconnect,
  watchAccount,
} from "wagmi/actions";
import { walletInfoSchema } from "../schemas/walletSchema";
import type { WalletInfo } from "../types/wallet";

// Everything that talks to a wallet. Import this file only when it's needed, because it's large.

let restoring: Promise<unknown> | undefined;

function current(): WalletInfo {
  const { address, connector, status } = getAccount(wagmiConfig);
  const wallet: WalletInfo = {
    address,
    connector,
    status: status === "reconnecting" ? "connecting" : status,
    chainId: getChainId(wagmiConfig),
    isWrongNetwork: false, // Add logic for supported chains if needed
  };
  if (process.env.NODE_ENV === "development") walletInfoSchema.parse(wallet);
  return wallet;
}

/** Calls `onChange` each time the wallet changes. Returns a way to stop. */
export function watch(onChange: (wallet: WalletInfo) => void): () => void {
  return watchAccount(wagmiConfig, { onChange: () => onChange(current()) });
}

/** Brings back the connection from the last visit, if the wallet still allows it. */
export function restore() {
  restoring ??= reconnect(wagmiConfig);
  return restoring;
}

export async function connect() {
  await restoring;
  if (current().status === "connected") return;
  const { connectors } = wagmiConfig;
  const preferred = connectors.find(({ type }) => type === "injected") ?? connectors[0];
  if (preferred) await connectWith(wagmiConfig, { connector: preferred });
}

export async function disconnect() {
  await disconnectFrom(wagmiConfig);
}
