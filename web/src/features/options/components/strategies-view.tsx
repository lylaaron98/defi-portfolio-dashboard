"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures, Lines } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import {
  cents,
  dollars,
  fullDay,
  percent,
  signedDollars,
  signedPercent,
  wholeDollars,
} from "@/lib/format";
import { Chip, Group, Select, SimpleGrid, Text } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { SHARES_EACH } from "../lib/cost";
import { orderFee, useFees } from "../lib/fees";
import {
  chanceOfProfit,
  type Leg,
  legsOf,
  middleVolatility,
  outcomes,
  profitAtExpiry,
  profitBefore,
  startCost,
  startingStrikes,
  STRATEGIES,
  strikesFor,
  usualRange,
} from "../lib/strategies";
import type { Expiry, ExpiryDate, Underlying } from "../lib/types";
import { ContractCount } from "./cost-panel";
import { ExpiryPick } from "./expiry-pick";
import { FeesForm } from "./fees-form";

const nameOf = ({ what, strike }: Pick<Leg, "what" | "strike">, symbol: string) =>
  what === "share" ? `${symbol} shares` : `${dollars(strike)} ${what}`;

interface StrategiesViewProps {
  chain: Underlying;
  dates: ExpiryDate[];
  expiry: Expiry;
  onDate: (date: string) => void;
  tools?: ReactNode;
}

/** Trades that combine options: what each part costs, and how the whole would pay. */
export function StrategiesView({ chain, dates, expiry, onDate, tools }: StrategiesViewProps) {
  const { symbol, share, rate } = chain;
  const { days, contracts } = expiry;
  const [chosen, setChosen] = useState(STRATEGIES[0].id);
  const [count, setCount] = useState(1);
  const [picked, setPicked] = useState<{ key: string; strikes: number[] } | null>(null);
  const fees = useFees();

  const strategy = STRATEGIES.find(({ id }) => id === chosen)!;
  const offered = strikesFor(strategy, contracts);
  const key = `${symbol} ${chosen}`;
  // Another date can have other strikes, and then it starts again
  const kept = picked?.key === key && picked.strikes.every((each) => offered.includes(each));
  const strikes = kept ? picked.strikes : startingStrikes(strategy, offered, share);
  const inOrder = strikes?.every((each, index) => !index || each > strikes[index - 1]);
  const found = strikes && inOrder ? legsOf(strategy, strikes, contracts, share) : null;

  return (
    <>
      <Panel
        note="Each part is bought at the ask or sold at the bid, and all of them expire on the same day."
        title={`${symbol} strategies`}
        tools={
          <Group align="flex-end" gap="sm">
            {tools}
            <ExpiryPick date={expiry.date} dates={dates} onDate={onDate} />
          </Group>
        }
      >
        <Chip.Group onChange={(next) => setChosen(String(next))} value={chosen}>
          <Group aria-label="Strategy" gap="xs" role="group">
            {STRATEGIES.map(({ id, name }) => (
              <Chip key={id} radius="xl" value={id} variant="light">
                {name}
              </Chip>
            ))}
          </Group>
        </Chip.Group>
        <Text maw={680} size="sm" style={{ textWrap: "pretty" }}>
          {strategy.about}
        </Text>
        <Group align="flex-end" gap="md">
          {strikes
            ? strategy.strikes.map((label, place) => (
                <Select
                  allowDeselect={false}
                  data={offered.map((each) => ({ value: String(each), label: dollars(each) }))}
                  key={label}
                  label={label}
                  onChange={(next) =>
                    next &&
                    setPicked({
                      key,
                      strikes: strikes.map((each, index) =>
                        index === place ? Number(next) : each,
                      ),
                    })
                  }
                  radius="xl"
                  value={String(strikes[place])}
                  w={{ base: "calc(50% - 8px)", sm: 170 }}
                />
              ))
            : null}
          <ContractCount onChange={setCount} value={count} />
        </Group>
        {!strikes ? (
          <Text size="sm">There aren’t enough strikes on this date for it.</Text>
        ) : !inOrder ? (
          <Text role="alert" size="sm">
            Each strike has to be higher than the one before it.
          </Text>
        ) : found && "missing" in found ? (
          <Text role="alert" size="sm">
            Nobody is offering to {found.side === "buy" ? "sell" : "buy"} the{" "}
            {nameOf({ what: found.missing.kind, strike: found.missing.strike }, symbol)} right now,
            so this can’t be worked out. Try another strike.
          </Text>
        ) : null}
      </Panel>
      {found && "legs" in found ? (
        <Outcome
          contracts={count}
          fee={fees ? orderFee(fees, count * found.legs.filter(isOption).length) : null}
          legs={found.legs}
          movement={{ share, days, rate, volatility: middleVolatility(contracts, share) }}
          symbol={symbol}
          title={`${strategy.name} until ${fullDay(expiry.date)}`}
        >
          <FeesForm fees={fees} />
        </Outcome>
      ) : null}
    </>
  );
}

const isOption = ({ what }: Leg) => what !== "share";

interface OutcomeProps {
  title: string;
  symbol: string;
  legs: Leg[];
  contracts: number;
  /** To open all of it, or null when none were added. */
  fee: number | null;
  movement: { share: number; days: number; rate: number; volatility: number | null };
  children: ReactNode;
}

function Outcome({ title, symbol, legs, contracts, fee, movement, children }: OutcomeProps) {
  const { share, days, rate, volatility } = movement;
  const shares = contracts * SHARES_EACH;
  const each = (fee ?? 0) / shares;
  const { most, least, evens } = outcomes(legs, each);
  const cost = cents(startCost(legs) * shares);
  const chance =
    volatility === null ? null : chanceOfProfit(legs, { share, days, rate, volatility }, each);

  const options = legs.filter(isOption);
  const gap = options.every((leg) => leg.gap !== null)
    ? cents(options.reduce((sum, leg) => sum + leg.gap!, 0) * shares)
    : null;

  // Wide enough to show every strike, where it breaks even, and a usual move either way
  const places = [
    ...options.map(({ strike }) => strike),
    ...evens.filter((at) => at < share * 1.6),
  ];
  const reach = Math.max(
    ...places.map((at) => Math.abs(at - share) * 1.35),
    volatility === null ? 0 : usualRange({ share, days, volatility }) * 1.5,
    share * 0.04,
  );
  const prices = Array.from({ length: 121 }, (_, index) =>
    Math.max(share - reach + (index / 60) * reach, 0.01),
  );
  const today = prices.map((price) => profitBefore(legs, price, days, rate, each));

  const limit = (value: number | null) =>
    value === null ? "No limit" : signedDollars(cents(value * shares));

  return (
    <>
      <Panel
        note={`The profit or loss on its last day${fee === null ? ", before fees" : ", after the fees to open it"}. The dashed line is today, by the usual formula.`}
        order={2}
        title={title}
      >
        <Figures
          items={[
            {
              label: cost < 0 ? "You’d be paid" : "You’d pay",
              value: dollars(Math.abs(cost)),
              note: legs.some(({ what }) => what === "share")
                ? `With ${shares} shares at ${dollars(share)}`
                : undefined,
            },
            { label: "The most you could make", value: limit(most), tone: "gain" },
            { label: "The most you could lose", value: limit(least), tone: "loss" },
            {
              label: "Chance of any profit",
              value: chance === null ? "–" : `About ${percent(chance * 100, 0)}`,
              note: "An estimate from today’s option prices",
            },
          ]}
        />
        <LineChart
          at={(index) => `${symbol} at ${dollars(prices[index])}`}
          axis={wholeDollars}
          dates={spread(prices.length, (index) => dollars(prices[index]))}
          format={signedDollars}
          height={280}
          label={`Profit or loss by the price of ${symbol}`}
          levels={[{ name: "Break even", value: 0 }]}
          series={[
            {
              name: "On its last day",
              values: prices.map((price) => cents(profitAtExpiry(legs, price, each) * shares)),
            },
            ...(days > 0 && today.every((value) => value !== null)
              ? [
                  {
                    name: "Today",
                    values: today.map((value) => cents(value! * shares)),
                    plain: true,
                  },
                ]
              : []),
          ]}
          still
        />
      </Panel>
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Panel order={3} title="What you’d trade">
          <DataTable
            across={2}
            columns={[
              {
                name: "Part",
                show: (leg) => `${leg.sign > 0 ? "Buy" : "Sell"} ${nameOf(leg, symbol)}`,
              },
              { name: "For one share", number: true, show: ({ price }) => dollars(price) },
              {
                name: "In all",
                number: true,
                show: ({ sign, price }) => signedDollars(-sign * cents(price * shares)),
              },
            ]}
            id={({ what, sign, strike }) => `${what} ${sign} ${strike}`}
            label="Parts of the trade"
            rows={legs}
          />
          <Text c="dimmed" size="xs" style={{ textWrap: "pretty" }}>
            {legs.some((leg) => isOption(leg) && leg.sign < 0)
              ? "An option you sold can be used against you before its last day, which can leave you holding or owing shares. Your broker will also hold money against it."
              : "The most you can lose on options you only buy is what you paid for them."}
          </Text>
        </Panel>
        <Panel order={3} title="What it costs to get in and out">
          <Lines
            items={[
              ...evens.map((at, index) => ({
                label: evens.length > 1 ? `Break even ${index + 1}` : "Break even",
                value: `${dollars(at)} (${signedPercent((at / share - 1) * 100)})`,
              })),
              {
                label: "Gap between bid and ask, all options",
                value: gap === null ? "–" : dollars(gap),
              },
              { label: "Fees to open", value: fee === null ? "Not added" : dollars(fee) },
              { label: "Fees to close early", value: fee === null ? "Not added" : dollars(fee) },
              {
                label:
                  fee === null
                    ? "Opening and closing now loses, before fees"
                    : "Opening and closing now loses",
                value: gap === null ? "–" : dollars(cents(gap + 2 * (fee ?? 0))),
                total: true,
              },
            ]}
          />
          <Text c="dimmed" size="xs" style={{ textWrap: "pretty" }}>
            Fees are worked out as one order for every option in it. Some brokers charge each part’s
            least fee separately, and buying shares has fees of its own.
          </Text>
          {children}
        </Panel>
      </SimpleGrid>
    </>
  );
}
