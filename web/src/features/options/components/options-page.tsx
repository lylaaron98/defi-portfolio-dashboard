"use client";

import { PageHead } from "@/components/page/page-head";
import { fullDay } from "@/lib/format";
import { SegmentedControl, Stack } from "@mantine/core";
import { useState } from "react";
import type { OptionChain } from "../lib/types";
import { ChainView } from "./chain-view";
import { TypedCost } from "./typed-cost";

export function OptionsPage({ chains, source }: { chains: OptionChain[]; source: string | null }) {
  const [symbol, setSymbol] = useState(chains[0].symbol);
  const [date, setDate] = useState(chains[0].expiries[1].date);
  const chain = chains.find((each) => each.symbol === symbol)!;
  const expiry = chain.expiries.find((each) => each.date === date) ?? chain.expiries[0];

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Options">
        Calls and puts on QQQ and SPY, and what each would have to do to pay off.
      </PageHead>
      <ChainView
        chain={chain}
        dates={chain.expiries}
        expiry={expiry}
        onDate={setDate}
        tools={
          <SegmentedControl
            aria-label="Share"
            data={chains.map((each) => each.symbol)}
            onChange={setSymbol}
            radius="xl"
            value={symbol}
          />
        }
        when={fullDay(chain.day)}
      />
      <TypedCost />
    </Stack>
  );
}
