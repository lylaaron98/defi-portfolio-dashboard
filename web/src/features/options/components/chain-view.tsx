"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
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
import { Group, SegmentedControl, Select, SimpleGrid, Text } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { roundTrip, SHARES_EACH } from "../lib/cost";
import { useFees } from "../lib/fees";
import { type OptionKind, priceOption, worthAtExpiry } from "../lib/pricing";
import type { Contract, Expiry, ExpiryDate, Priced, Underlying } from "../lib/types";
import { ContractCount, CostPanel } from "./cost-panel";

const inDays = (days: number) => (days === 1 ? "1 day" : `${days} days`);
const NONE = "–";

const isPriced = (contract: Contract): contract is Priced =>
  contract.ask !== null && contract.volatility !== null;

function ContractDetail({
  chain,
  expiry,
  contract,
  count,
}: {
  chain: Underlying;
  expiry: Expiry;
  contract: Priced;
  count: number;
}) {
  const { kind, strike, ask, volatility } = contract;
  const { share, rate } = chain;
  const shares = count * SHARES_EACH;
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
              label: `${chain.symbol} price to break even before fees`,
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

interface ChainViewProps {
  chain: Underlying;
  /** When the share price is from. */
  when: string;
  dates: ExpiryDate[];
  expiry: Expiry;
  onDate: (date: string) => void;
  /** Said after what the prices are for. */
  note?: string;
  /** Where to choose the share, when that's done beside the other choices. */
  tools?: ReactNode;
}

/** One expiry's calls or puts, and how the one picked would pay. */
export function ChainView({ chain, when, dates, expiry, onDate, note, tools }: ChainViewProps) {
  const { symbol, share, rate } = chain;
  const [kind, setKind] = useState<OptionKind>("call");
  const [count, setCount] = useState(1);
  const fees = useFees();
  const [picked, setPicked] = useState<{ symbol: string; strike: number } | null>(null);
  const contracts = expiry.contracts.filter((each) => each.kind === kind);

  const nearest = contracts.reduce<Contract | null>(
    (best, each) =>
      best && Math.abs(each.strike - share) >= Math.abs(best.strike - share) ? best : each,
    null,
  );
  const contract =
    contracts.find((each) => picked?.symbol === symbol && each.strike === picked.strike) ?? nearest;
  const pays = (each: Contract) => worthAtExpiry(kind, share, each.strike) > 0;
  const greek = (name: "delta" | "theta", digits: number) => (each: Contract) =>
    each.volatility === null
      ? NONE
      : decimal(
          priceOption({
            kind,
            share,
            strike: each.strike,
            days: expiry.days,
            volatility: each.volatility,
            rate,
          })[name],
          digits,
        );
  const cost = ({ bid, ask }: Contract) =>
    bid === null || ask === null || ask < bid ? null : roundTrip({ bid, ask }, count, fees).percent;
  const middle =
    nearest?.bid != null && nearest.ask !== null
      ? dollars(cents((nearest.bid + nearest.ask) / 2))
      : NONE;
  const curve = contracts.filter((each) => each.volatility !== null);

  return (
    <>
      <Panel
        note={`Prices for one share. A contract covers ${SHARES_EACH}. Pick one to see what it costs and how it pays. Cost is what buying and selling straight away would lose${fees ? "" : ", before fees"}.${note ? ` ${note}` : ""}`}
        title={`${symbol} ${kind}s`}
        tools={
          <Group gap="sm">
            {tools}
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
              data={dates.map((each) => ({
                value: each.date,
                label: `${fullDay(each.date)}, ${inDays(each.days)}`,
              }))}
              onChange={(next) => next && onDate(next)}
              radius="xl"
              value={expiry.date}
              w={220}
            />
          </Group>
        }
      >
        <Figures
          items={[
            { label: `${symbol} share price`, value: dollars(share), note: when },
            {
              label: "Nearest contract",
              value: middle,
              note: nearest
                ? `Strike ${dollars(nearest.strike)}, halfway between bid and ask`
                : undefined,
            },
            {
              label: "Implied volatility",
              value: nearest?.volatility ? percent(nearest.volatility * 100, 1) : NONE,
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
            { name: "Bid", number: true, show: ({ bid }) => (bid === null ? NONE : dollars(bid)) },
            { name: "Ask", number: true, show: ({ ask }) => (ask === null ? NONE : dollars(ask)) },
            {
              name: "Cost",
              number: true,
              by: (each) => cost(each) ?? Infinity,
              show: (each) => {
                const lost = cost(each);
                return lost === null ? NONE : percent(lost, 1);
              },
            },
            {
              name: "Volatility",
              number: true,
              wide: true,
              show: ({ volatility }) => (volatility === null ? NONE : percent(volatility * 100, 1)),
            },
            { name: "Delta", number: true, show: greek("delta", 2) },
            { name: "Theta", number: true, wide: true, show: greek("theta", 3) },
            {
              name: "Traded",
              number: true,
              wide: true,
              by: ({ volume }) => volume ?? -1,
              show: ({ volume }) => (volume === null ? NONE : amount(volume)),
            },
            {
              name: "Still open",
              number: true,
              wide: true,
              by: ({ open }) => open ?? -1,
              show: ({ open }) => (open === null ? NONE : amount(open)),
            },
          ]}
          empty={`No ${kind}s for this date.`}
          id={({ id }) => id}
          label={`${symbol} ${kind}s until ${fullDay(expiry.date)}`}
          onPick={({ strike }) => setPicked({ symbol, strike })}
          picked={contract?.id}
          rows={contracts}
        />
      </Panel>

      {contract && contract.ask !== null ? (
        <CostPanel
          contracts={count}
          order={3}
          quote={{
            kind,
            share,
            strike: contract.strike,
            days: expiry.days,
            rate,
            bid: contract.bid,
            ask: contract.ask,
          }}
          symbol={symbol}
          title={`What the ${dollars(contract.strike)} ${kind} costs to trade`}
          tools={<ContractCount onChange={setCount} value={count} />}
        />
      ) : null}

      {contract && isPriced(contract) ? (
        <ContractDetail chain={chain} contract={contract} count={count} expiry={expiry} />
      ) : contract && contract.ask === null ? (
        <Text c="dimmed" size="sm">
          Nobody is offering the {dollars(contract.strike)} {kind} right now, so how it would pay
          can’t be worked out.
        </Text>
      ) : null}

      {curve.length > 1 ? (
        <Panel
          note="Traders often pay more for strikes far below the share price, as cover against a fall."
          order={4}
          title="Implied volatility by strike"
        >
          <LineChart
            at={(index) => `Strike ${dollars(curve[index].strike)}`}
            dates={spread(curve.length, (index) => dollars(curve[index].strike))}
            format={(value) => percent(value, 1)}
            height={200}
            key={`${symbol} ${expiry.date}`}
            label="Implied volatility by strike"
            series={[
              {
                name: "Volatility",
                values: curve.map(({ volatility }) => (volatility ?? 0) * 100),
              },
            ]}
          />
          <Text c="dimmed" size="xs">
            Interest is taken as {percent(rate * 100, 1)} a year, and dividends aren’t counted.
          </Text>
        </Panel>
      ) : null}
    </>
  );
}
