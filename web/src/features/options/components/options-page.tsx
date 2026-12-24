"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import {
  amount,
  cents,
  decimal,
  dollars,
  fullDay,
  percent,
  signedDollars,
  signedPercent,
  wholeDollars,
} from "@/lib/format";
import {
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
} from "@mantine/core";
import { useState } from "react";
import { type OptionKind, priceOption, worthAtExpiry } from "../lib/pricing";
import type { Contract, Expiry, OptionChain } from "../lib/types";

const SHARES_EACH = 100;
const inDays = (days: number) => (days === 1 ? "1 day" : `${days} days`);

function ContractDetail({
  chain,
  expiry,
  contract,
}: {
  chain: OptionChain;
  expiry: Expiry;
  contract: Contract;
}) {
  const [count, setCount] = useState<number | string>(1);
  const { kind, strike, ask, volatility } = contract;
  const { share, rate } = chain;
  const shares = (Number(count) || 0) * SHARES_EACH;
  const paid = cents(ask * shares);
  const even = kind === "call" ? strike + ask : strike - ask;
  const greeks = priceOption({ kind, share, strike, days: expiry.days, volatility, rate });

  // Wide enough to show the strike, the share price and the break-even point
  const reach = Math.max(Math.abs(even - share) * 1.8, share * 0.06);
  const prices = Array.from({ length: 81 }, (_, index) => share - reach + (index / 40) * reach);
  const at = (days: number) =>
    prices.map((price) =>
      cents(
        priceOption({ kind, share: price, strike, days, volatility, rate }).value * shares - paid,
      ),
    );

  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
      <Panel
        note="Buying at the asking price, before fees. The dashed line is today, by the usual formula."
        order={3}
        title={`If you bought the ${dollars(strike)} ${kind}`}
        tools={
          <NumberInput
            allowDecimal={false}
            allowNegative={false}
            clampBehavior="strict"
            label="Contracts"
            max={100}
            min={0}
            onChange={setCount}
            radius="xl"
            value={count}
            w={120}
          />
        }
      >
        <LineChart
          at={(index) => `${chain.symbol} at ${dollars(prices[index])}`}
          axis={wholeDollars}
          dates={spread(prices.length, (index) => dollars(prices[index]))}
          format={signedDollars}
          height={240}
          label={`Profit or loss by the price of ${chain.symbol}`}
          levels={[{ name: "Break even", value: 0 }]}
          series={[
            { name: "When it expires", values: at(0) },
            { name: "Today", values: at(expiry.days), plain: true },
          ]}
        />
        <Lines
          items={[
            { label: "You’d pay", value: dollars(paid) },
            { label: "The most you could lose", value: dollars(paid) },
            {
              label: `${chain.symbol} price to break even`,
              value: `${dollars(even)} (${signedPercent((even / share - 1) * 100)})`,
            },
            {
              label: `If ${chain.symbol} stays at ${dollars(share)}`,
              value: signedDollars(worthAtExpiry(kind, share, strike) * shares - paid),
            },
          ]}
        />
      </Panel>
      <Panel
        note="Estimates for one share of the contract, worked out from its price."
        order={3}
        title="What moves its price"
      >
        <DataTable
          columns={[
            { name: "Name", show: ({ name }) => name, sub: ({ means }) => means },
            { name: "Now", number: true, show: ({ value }) => value },
          ]}
          id={({ name }) => name}
          label="Greeks"
          rows={[
            {
              name: "Delta",
              means: `If ${chain.symbol} rises $1, the option changes by about this much.`,
              value: signedDollars(greeks.delta),
            },
            {
              name: "Gamma",
              means: `If ${chain.symbol} rises $1, delta changes by this much.`,
              value: decimal(greeks.gamma, 3),
            },
            {
              name: "Theta",
              means: "What one day passing does, if nothing else changes.",
              value: signedDollars(greeks.theta),
            },
            {
              name: "Vega",
              means: "What one more point of expected movement does.",
              value: signedDollars(greeks.vega),
            },
            {
              name: "Implied volatility",
              means: "How much movement over a year its price allows for.",
              value: percent(volatility * 100, 1),
            },
          ]}
        />
      </Panel>
    </SimpleGrid>
  );
}

export function OptionsPage({ chains, source }: { chains: OptionChain[]; source: string | null }) {
  const [symbol, setSymbol] = useState(chains[0].symbol);
  const [date, setDate] = useState(chains[0].expiries[1].date);
  const [kind, setKind] = useState<OptionKind>("call");
  const chain = chains.find((each) => each.symbol === symbol)!;
  const expiry = chain.expiries.find((each) => each.date === date) ?? chain.expiries[0];
  const contracts = expiry.contracts.filter((each) => each.kind === kind);
  const { share } = chain;

  const nearest = contracts.reduce((best, each) =>
    Math.abs(each.strike - share) < Math.abs(best.strike - share) ? each : best,
  );
  const [strike, setStrike] = useState<number | null>(null);
  const contract = contracts.find((each) => each.strike === strike) ?? nearest;
  const pays = (each: Contract) => worthAtExpiry(kind, share, each.strike) > 0;
  const middle = cents((nearest.bid + nearest.ask) / 2);
  const greeksOf = ({ strike: at, volatility }: Contract) =>
    priceOption({ kind, share, strike: at, days: expiry.days, volatility, rate: chain.rate });

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Options">
        Calls and puts on QQQ and SPY, and what each would have to do to pay off.
      </PageHead>

      <Panel
        note={`Prices for one share. A contract covers ${SHARES_EACH}. Pick one to see how it pays.`}
        title={`${symbol} ${kind}s`}
        tools={
          <Group gap="sm">
            <SegmentedControl
              aria-label="Share"
              data={chains.map((each) => each.symbol)}
              onChange={(next) => {
                setSymbol(next);
                setStrike(null);
              }}
              radius="xl"
              value={symbol}
            />
            <SegmentedControl
              aria-label="Calls or puts"
              data={[
                { value: "call", label: "Calls" },
                { value: "put", label: "Puts" },
              ]}
              onChange={setKind}
              radius="xl"
              value={kind}
            />
            <Select
              allowDeselect={false}
              aria-label="Expires"
              data={chain.expiries.map((each) => ({
                value: each.date,
                label: `${fullDay(each.date)}, ${inDays(each.days)}`,
              }))}
              onChange={(next) => next && setDate(next)}
              radius="xl"
              value={expiry.date}
              w={220}
            />
          </Group>
        }
      >
        <Figures
          items={[
            { label: `${symbol} share price`, value: dollars(share), note: fullDay(chain.day) },
            {
              label: "Nearest contract",
              value: dollars(middle),
              note: `Strike ${dollars(nearest.strike)}, halfway between bid and ask`,
            },
            {
              label: "Implied volatility",
              value: percent(nearest.volatility * 100, 1),
              note: "At the nearest strike",
            },
            { label: "Expires in", value: inDays(expiry.days), note: fullDay(expiry.date) },
          ]}
        />
        <DataTable<Contract>
          across={4}
          columns={[
            {
              name: "Strike",
              show: (each) => dollars(each.strike),
              sub: (each) => (pays(each) ? "Would pay now" : undefined),
            },
            { name: "Bid", number: true, show: ({ bid }) => dollars(bid) },
            { name: "Ask", number: true, show: ({ ask }) => dollars(ask) },
            {
              name: "Volatility",
              number: true,
              show: ({ volatility }) => percent(volatility * 100, 1),
            },
            { name: "Delta", number: true, show: (each) => decimal(greeksOf(each).delta, 2) },
            {
              name: "Theta",
              number: true,
              wide: true,
              show: (each) => decimal(greeksOf(each).theta, 3),
            },
            {
              name: "Traded",
              number: true,
              wide: true,
              by: ({ volume }) => volume,
              show: ({ volume }) => amount(volume),
            },
            {
              name: "Still open",
              number: true,
              wide: true,
              by: ({ open }) => open,
              show: ({ open }) => amount(open),
            },
          ]}
          id={({ id }) => id}
          label={`${symbol} ${kind}s until ${fullDay(expiry.date)}`}
          onPick={(each) => setStrike(each.strike)}
          picked={contract.id}
          rows={contracts}
        />
      </Panel>

      <ContractDetail chain={chain} contract={contract} expiry={expiry} />

      <Panel
        note="Traders often pay more for strikes far below the share price, as cover against a fall."
        order={4}
        title="Implied volatility by strike"
      >
        <LineChart
          at={(index) => `Strike ${dollars(contracts[index].strike)}`}
          dates={spread(contracts.length, (index) => dollars(contracts[index].strike))}
          format={(value) => percent(value, 1)}
          height={200}
          key={contract.id.split(" ").slice(0, 2).join(" ")}
          label="Implied volatility by strike"
          series={[
            { name: "Volatility", values: contracts.map(({ volatility }) => volatility * 100) },
          ]}
        />
        <Text c="dimmed" size="xs">
          Interest is taken as {percent(chain.rate * 100, 1)} a year, and dividends aren’t counted.
        </Text>
      </Panel>
    </Stack>
  );
}
