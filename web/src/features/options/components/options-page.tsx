"use client";

import { PageHead } from "@/components/page/page-head";
import { SubPages } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { fullDay } from "@/lib/format";
import { SegmentedControl, Stack } from "@mantine/core";
import { useState } from "react";
import type { OptionChain } from "../lib/types";
import { ChainView } from "./chain-view";
import { StrategiesView } from "./strategies-view";
import { TypedCost } from "./typed-cost";
import { VolatilityView } from "./volatility-view";

export function OptionsPage({ chains, source }: { chains: OptionChain[]; source: string | null }) {
  const [symbol, setSymbol] = useState(chains[0].symbol);
  const [date, setDate] = useState(chains[0].expiries[1].date);
  const chain = chains.find((each) => each.symbol === symbol)!;
  const expiry = chain.expiries.find((each) => each.date === date) ?? chain.expiries[0];

  const shared = {
    chain,
    dates: chain.expiries,
    expiry,
    onDate: setDate,
    tools: (
      <SegmentedControl
        aria-label="Share"
        data={chains.map((each) => each.symbol)}
        onChange={setSymbol}
        radius="xl"
        value={symbol}
      />
    ),
  };

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Options">
        Calls and puts on QQQ and SPY, alone or combined, and what each would have to do to pay off.
      </PageHead>
      <SubPages
        label="Options"
        page={ROUTES.OPTIONS}
        parts={{
          chain: <ChainView {...shared} when={fullDay(chain.day)} />,
          strategies: <StrategiesView {...shared} />,
          volatility: <VolatilityView {...shared} all={chain.expiries} />,
          cost: <TypedCost />,
        }}
      />
    </Stack>
  );
}
