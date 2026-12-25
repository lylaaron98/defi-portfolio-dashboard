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
  shortDay,
  signedDollars,
  signedPercent,
  toneOf,
  wholeDollars,
} from "@/lib/format";
import { Alert, Group, NumberInput, SegmentedControl, SimpleGrid, Stack } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import { fairValue, positionOf, type Side, type Size, TICK } from "../lib/futures";
import type { FutureMonth, FuturesMarket } from "../lib/types";

const points = (value: number) => decimal(value, 2);
const signedPoints = (value: number) => (cents(value) > 0 ? "+" : "") + points(value);
const last = (values: number[]) => values[values.length - 1];
const today = (values: number[]) => last(values) - values[values.length - 2];

interface PickedProps {
  market: FuturesMarket;
  month: FutureMonth;
  size: Size;
}

function PositionPanel({ market, month, size }: PickedProps) {
  const [side, setSide] = useState<Side>("buy");
  const [typedCount, setCount] = useState<number | string>(1);
  const [typedMoney, setMoney] = useState<number | string>(2000);
  const count = Number(typedCount) || 0;
  const money = Number(typedMoney) || 0;
  const symbol = market.symbols[size] + month.code;
  const price = last(month.prices);
  const { controls, eachPoint, toOpen, toKeep, canOpen, moneyAt, asksAt, emptyAt } = positionOf({
    side,
    count,
    price,
    perPoint: market.perPoint[size],
    money,
    deposit: market.deposits[size],
  });

  // Wide enough to show the account running out, where that's within reach
  const reach = Math.min(
    Math.max(Math.abs((emptyAt ?? 0) - price) * 1.15, price * 0.05),
    price * 0.3,
  );
  const prices = Array.from({ length: 81 }, (_, index) => price - reach + (index / 40) * reach);
  const change = (at: number | null) =>
    at === null ? "Out of reach" : `${points(at)} (${signedPercent((at / price - 1) * 100, 1)})`;

  return (
    <Panel
      note="You only put down a deposit, but you gain or lose on the full amount. Before fees."
      order={2}
      title={side === "buy" ? `If you bought ${symbol}` : `If you sold ${symbol} short`}
      tools={
        <Group align="flex-end" gap="sm">
          <SegmentedControl
            aria-label="Buy or sell"
            data={[
              { value: "buy", label: "Buy" },
              { value: "sell", label: "Sell" },
            ]}
            onChange={setSide}
            radius="xl"
            value={side}
          />
          <NumberInput
            allowDecimal={false}
            allowNegative={false}
            clampBehavior="strict"
            label="Contracts"
            max={100}
            min={0}
            onChange={setCount}
            radius="xl"
            value={typedCount}
            w={110}
          />
          <NumberInput
            allowNegative={false}
            clampBehavior="strict"
            decimalScale={2}
            label="Money in the account"
            max={10_000_000}
            min={0}
            onChange={setMoney}
            prefix="$"
            radius="xl"
            step={500}
            thousandSeparator=","
            value={typedMoney}
            w={170}
          />
        </Group>
      }
    >
      {count > 0 && !canOpen ? (
        <Alert
          color="yellow"
          icon={<IconAlertTriangle aria-hidden />}
          radius="lg"
          role="status"
          title="Not enough to open this"
          variant="light"
        >
          The deposit is {dollars(toOpen)}, and the account has {dollars(money)}.
        </Alert>
      ) : null}
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="xl">
        <LineChart
          at={(index) => `${symbol} at ${points(prices[index])}`}
          axis={wholeDollars}
          dates={spread(prices.length, (index) => amount(prices[index], 0))}
          format={dollars}
          height={280}
          label={`Money left in the account by the price of ${symbol}`}
          levels={
            canOpen
              ? [
                  { name: "Broker asks for more", value: toKeep },
                  { name: "Nothing left", value: 0 },
                ]
              : []
          }
          series={[{ name: "Money left", values: prices.map(moneyAt) }]}
        />
        <Lines
          items={[
            { label: "Full amount you’d gain or lose on", value: dollars(controls) },
            { label: "Deposit to open", value: dollars(toOpen) },
            { label: "Must stay in the account", value: dollars(toKeep) },
            {
              label: "Full amount next to your money",
              value: money ? `${decimal(controls / money, 1)} times` : "No money in the account",
            },
            {
              label: `If ${symbol} ${side === "buy" ? "falls" : "rises"} 1%`,
              value: signedDollars(-controls / 100),
              tone: toneOf(-controls / 100),
            },
            ...(canOpen
              ? [
                  { label: "Broker asks for more money at", value: change(asksAt) },
                  { label: "Nothing left at", value: change(emptyAt) },
                ]
              : []),
            { label: "Each point is worth", value: dollars(eachPoint) },
          ]}
        />
      </SimpleGrid>
      <p style={{ color: "var(--app-muted)", fontSize: "0.8125rem", margin: 0 }}>
        A fast move can take more than the account holds, and you’d owe the rest. Brokers can ask
        for a bigger deposit than this, and change it at any time.
      </p>
    </Panel>
  );
}

function FairPanel({ market, month, size }: PickedProps) {
  const { index, rate, levels, months } = market;
  const { days, dividends, prices } = month;
  const level = last(levels);
  const price = last(prices);
  const { interest, value } = fairValue({ level, rate, days, dividends });
  const next = months[months.indexOf(month) + 1];
  const apart = next ? last(next.prices) - price : 0;

  return (
    <Panel
      note="A future saves you paying for the shares today, so it adds interest. It takes off the dividends you miss."
      order={4}
      title="Why it isn’t the index price"
    >
      <Lines
        items={[
          { label: `${index} index`, value: points(level) },
          {
            label: `Interest for ${days} days, at ${percent(rate * 100, 1)} a year`,
            value: signedPoints(interest),
          },
          { label: "Dividends before it expires", value: signedPoints(-dividends) },
          { label: "Fair value", value: points(value), total: true },
          { label: "Price now", value: points(price) },
          { label: "Price next to fair value", value: signedPoints(price - value) },
          ...(next
            ? [
                {
                  label: `Moving on to ${market.symbols[size]}${next.code}`,
                  value: `${signedPoints(apart)} points, ${signedDollars(
                    apart * market.perPoint[size],
                  )} a contract`,
                },
              ]
            : []),
        ]}
      />
    </Panel>
  );
}

function TermsPanel({ market, month, size }: PickedProps) {
  const perPoint = market.perPoint[size];
  return (
    <Panel
      note="These are the exchange’s real terms. The prices, deposits and amounts traded are samples."
      order={5}
      title={`What an ${market.symbols[size]} contract is`}
    >
      <Lines
        items={[
          { label: "Follows", value: `${market.index}, as ${market.fund} does` },
          { label: "One point", value: dollars(perPoint) },
          {
            label: "Smallest price change",
            value: `${points(TICK)} points, ${dollars(TICK * perPoint)}`,
          },
          { label: "Last day", value: fullDay(month.expires) },
          { label: "At the end", value: "Settled in cash, no shares change hands" },
          { label: "Opens, New York time", value: "Sunday to Thursday, 6 pm" },
          { label: "Closes, New York time", value: "5 pm the next day" },
        ]}
      />
    </Panel>
  );
}

export function FuturesPage({
  markets,
  source,
}: {
  markets: FuturesMarket[];
  source: string | null;
}) {
  const [index, setIndex] = useState(markets[0].index);
  const [size, setSize] = useState<Size>("micro");
  const [expires, setExpires] = useState(markets[0].months[0].expires);
  const market = markets.find((each) => each.index === index)!;
  const { dates, levels, months, symbols, perPoint, deposits } = market;
  const month = months.find((each) => each.expires === expires) ?? months[0];
  const symbol = symbols[size] + month.code;
  const price = last(month.prices);
  const moved = today(month.prices);
  const picked = { market, month, size };

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Futures">
        Contracts on the Nasdaq-100 and S&P 500, and what a small deposit puts at risk.
      </PageHead>

      <Panel
        note="Prices are in index points. Pick an expiry date to see more about it below."
        title={`${index} futures`}
        tools={
          <Group gap="sm">
            <SegmentedControl
              aria-label="Index"
              data={markets.map((each) => each.index)}
              onChange={setIndex}
              radius="xl"
              value={index}
            />
            <SegmentedControl
              aria-label="Contract size"
              data={[
                { value: "micro", label: "Micro" },
                { value: "mini", label: "E-mini" },
              ]}
              onChange={setSize}
              radius="xl"
              value={size}
            />
          </Group>
        }
      >
        <Figures
          items={[
            { label: symbol, value: points(price), note: `Until ${fullDay(month.expires)}` },
            {
              label: "Today",
              value: signedPoints(moved),
              note: signedPercent((moved / (price - moved)) * 100),
              tone: toneOf(moved),
            },
            {
              label: "One contract covers",
              value: dollars(price * perPoint[size]),
              note: `${dollars(perPoint[size])} for each point`,
            },
            {
              label: "Deposit to open one",
              value: dollars(deposits[size].open),
              note: `${percent((deposits[size].open / (price * perPoint[size])) * 100, 1)} of what it covers`,
            },
          ]}
        />
        <DataTable<FutureMonth>
          across={3}
          columns={[
            {
              name: "Expires",
              show: (each) => fullDay(each.expires),
              sub: (each) => `${symbols[size]}${each.code}, ${each.days} days`,
            },
            { name: "Price", number: true, show: ({ prices }) => points(last(prices)) },
            {
              name: "Today",
              number: true,
              show: ({ prices }) => signedPoints(today(prices)),
              tone: ({ prices }) => toneOf(today(prices)),
            },
            {
              name: "Above index",
              number: true,
              show: ({ prices }) => signedPoints(last(prices) - last(levels)),
            },
            {
              name: "Traded",
              number: true,
              wide: true,
              by: ({ sizes }) => sizes[size].volume,
              show: ({ sizes }) => amount(sizes[size].volume),
            },
            {
              name: "Still open",
              number: true,
              wide: true,
              by: ({ sizes }) => sizes[size].open,
              show: ({ sizes }) => amount(sizes[size].open),
            },
          ]}
          id={({ code }) => code}
          label={`${index} futures by expiry date`}
          onPick={(each) => setExpires(each.expires)}
          picked={month.code}
          rows={months}
        />
      </Panel>

      <PositionPanel {...picked} />

      <Panel
        note="The two meet on the last day, so the gap closes as it gets nearer."
        order={3}
        title={`${symbol} and its index`}
      >
        <LineChart
          at={(place) => fullDay(dates[place])}
          axis={(value) => amount(value, 0)}
          dates={spread(dates.length, (place) => shortDay(dates[place]))}
          format={points}
          height={260}
          key={`${index} ${month.code}`}
          label={`${symbol} and the ${index} over ${dates.length} trading days`}
          series={[
            { name: symbol, values: month.prices },
            { name: index, values: levels, plain: true },
          ]}
        />
      </Panel>

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <FairPanel {...picked} />
        <TermsPanel {...picked} />
      </SimpleGrid>
    </Stack>
  );
}
