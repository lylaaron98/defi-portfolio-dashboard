"use client";

import { Button } from "@mantine/core";
import { useWalletContext } from "./WalletProvider";

export function ConnectWalletButton() {
  const { wallet, waiting, connect, disconnect, prepare } = useWalletContext();

  if (wallet.address) {
    return (
      <Button onClick={disconnect} radius="xl" size="sm" variant="light">
        {`${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)}`}
      </Button>
    );
  }

  return (
    <Button
      disabled={waiting}
      onClick={connect}
      onFocus={prepare}
      onPointerEnter={prepare}
      radius="xl"
      size="sm"
      variant="light"
    >
      {waiting ? "Connecting..." : "Connect Wallet"}
    </Button>
  );
}
