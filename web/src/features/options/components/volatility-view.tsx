"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { cents, dollars, fullDay, percent, signedPercent } from "@/lib/format";
import { Group, Text } from "@mantine/core";
import type { ReactNode } from "react";
import { middleVolatility, usualRange } from "../lib/strategies";
import type { Contract, Expiry, ExpiryDate, Underlying } from "../lib/types";
import { ExpiryPick, inDays } from "./expiry-pick";

const volatilities = (contracts: Contract[], kind: Contract["kind"]) =>
  new Map(
    contracts.flatMap((each) =>
      each.kind === kind && each.volatility !== null ? [[each.strike, each.volatility * 100]] : [],
    ),
  );

interface VolatilityViewProps {
  chain: Underlying;
  dates: ExpiryDate[];
  expiry: Expiry;
  /** Every date whose prices are known, to compare them. */
  all?: Expiry[];
  onDate: (date: string) => void;
  tools?: ReactNode;
}

/** How far option prices allow for the share to move, by date and by strike. */
export function VolatilityView({
  chain,
  dates,
  expiry,
  all = [],
  onDate,
  tools,
}: VolatilityViewProps) {
  const { symbol, share, rate } = chain;
  const middle = middleVolatility(expiry.contracts, share);
  const rangeOf = ({ days, contracts }: Expiry) => {
    const volatility = middleVolatility(contracts, share);
    return volatility === null
      ? null
      : { volatility, move: usualRange({ share, days, volatility }) };
  };
  const now = rangeOf(expiry);

  const calls = volatilities(expiry.contracts, "call");
  const puts = volatilities(expiry.contracts, "put");
  const strikes = [...calls.keys()].filter((strike) => puts.has(strike)).sort((a, b) => a - b);

  const path = (sign: 1 | -1) =>
    Array.from({ length: expiry.days + 1 }, (_, days) =>
      cents(share + sign * usualRange({ share, days, volatility: middle ?? 0 })),
    );

  return (
    <>
      <Panel
        note={`Going by option prices, ${symbol} should end inside this range about two times in three. It’s what traders are paying for, not a forecast.`}
        title={`How far ${symbol} could move`}
        tools={
          <Group gap="sm">
            {tools}
            <ExpiryPick date={expiry.date} dates={dates} onDate={onDate} />
          </Group>
        }
      >
        {now ? (
          <>
            <Figures
              items={[
                {
                  label: `Usual move by ${fullDay(expiry.date)}`,
                  value: `±${dollars(now.move)}`,
                  note: `${percent((now.move / share) * 100, 1)} of ${dollars(share)}`,
                },
                { label: "Top of the range", value: dollars(share + now.move) },
                { label: "Bottom of the range", value: dollars(share - now.move) },
                {
                  label: "Implied volatility",
                  value: percent(now.volatility * 100, 1),
                  note: "At the strike nearest the share price",
                },
              ]}
            />
            {expiry.days > 1 ? (
              <LineChart
                at={(index) => (index ? `In ${inDays(index)}` : "Today")}
                dates={spread(expiry.days + 1, (index) => (index ? inDays(index) : "Today"))}
                format={dollars}
                height={240}
                key={`${symbol} ${expiry.date}`}
                label={`Range ${symbol} should usually end inside`}
                levels={[{ name: "Now", value: share }]}
                series={[
                  { name: "Top", values: path(1) },
                  { name: "Bottom", values: path(-1), plain: true },
                ]}
              />
            ) : null}
          </>
        ) : (
          <Text size="sm">These options have no volatility to work with right now.</Text>
        )}
      </Panel>

      {all.length > 1 ? (
        <Panel
          note="A date with higher volatility than the ones around it often has news due before it."
          order={2}
          title="By expiry date"
        >
          <DataTable
            across={3}
            columns={[
              {
                name: "Expires",
                show: ({ date }) => fullDay(date),
                sub: ({ days }) => `In ${inDays(days)}`,
              },
              {
                name: "Volatility",
                number: true,
                show: (each) => {
                  const range = rangeOf(each);
                  return range ? percent(range.volatility * 100, 1) : "–";
                },
              },
              {
                name: "Usual move",
                number: true,
                show: (each) => {
                  const range = rangeOf(each);
                  return range ? `±${dollars(range.move)}` : "–";
                },
              },
              {
                name: "Of its price",
                number: true,
                show: (each) => {
                  const range = rangeOf(each);
                  return range ? `±${percent((range.move / share) * 100, 1)}` : "–";
                },
              },
            ]}
            id={({ date }) => date}
            label={`${symbol} usual move by expiry date`}
            onPick={({ date }) => onDate(date)}
            picked={expiry.date}
            rows={all}
          />
        </Panel>
      ) : null}

      {strikes.length > 1 ? (
        <Panel
          note="Traders often pay more for strikes far below the share price, as cover against a fall."
          order={3}
          title="By strike"
        >
          <LineChart
            at={(index) =>
              `Strike ${dollars(strikes[index])}, ${signedPercent((strikes[index] / share - 1) * 100, 1)} from now`
            }
            dates={spread(strikes.length, (index) => dollars(strikes[index]))}
            format={(value) => percent(value, 1)}
            height={220}
            key={`${symbol} ${expiry.date}`}
            label="Implied volatility by strike"
            series={[
              { name: "Calls", values: strikes.map((strike) => calls.get(strike)!) },
              { name: "Puts", values: strikes.map((strike) => puts.get(strike)!), plain: true },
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
