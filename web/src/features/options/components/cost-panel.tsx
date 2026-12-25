"use client";

import { DataTable } from "@/components/page/data-table";
import { type Figure, Figures, Lines } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { dollars, percent, signedPercent } from "@/lib/format";
import { NumberInput, SimpleGrid, Stack, Text } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { breakEvens, looksOld, type Quote, roundTrip } from "../lib/cost";
import { type Fees, useFees } from "../lib/fees";
import { FeesForm } from "./fees-form";

const inDays = (days: number) => (days === 1 ? "in 1 day" : `in ${days} days`);

export function ContractCount({
  value,
  onChange,
}: {
  value: number;
  onChange: (count: number) => void;
}) {
  // The box can be empty for a moment while a new number is typed
  const [typed, setTyped] = useState<number | string>(value);
  return (
    <NumberInput
      allowDecimal={false}
      allowNegative={false}
      clampBehavior="blur"
      label="Contracts"
      max={100}
      min={1}
      onBlur={() => setTyped(value)}
      onChange={(next) => {
        setTyped(next);
        onChange(Math.min(Math.max(Number(next) || 1, 1), 100));
      }}
      radius="xl"
      value={typed}
      w={120}
    />
  );
}

interface CostProps {
  /** Such as QQQ, or "The share" when it isn't known. */
  symbol: string;
  quote: Quote;
  contracts: number;
  fees: Fees | null;
}

function Cost({ symbol, quote, contracts, fees }: CostProps) {
  const { share, kind, days } = quote;
  const { paid, gap, fee, total, percent: lost } = roundTrip(quote, contracts, fees);
  const { evens, usualMove } = breakEvens(quote, contracts, fees);
  const last = evens[evens.length - 1];
  const today = evens.length > 1 ? evens[0] : null;
  const way = kind === "call" ? "rise" : "fall";

  const move = (to: number | null): Pick<Figure, "value" | "note"> => {
    if (to === null) return { value: "Not possible", note: "No share price would be enough" };
    const change = to - share;
    return {
      // Only when the share's price and the option's are from different times
      value: change * (kind === "call" ? 1 : -1) > 0 ? dollars(Math.abs(change)) : "Already there",
      note: `To ${dollars(to)}, ${signedPercent((change / share) * 100)}`,
    };
  };

  return (
    <Stack gap="lg">
      <Figures
        items={[
          {
            label: "Buying and selling now loses",
            value: dollars(total),
            note: `${percent(lost, 1)} of the ${dollars(paid)} you’d pay`,
          },
          ...(today ? [{ label: `${symbol} has to ${way} today`, ...move(today.share) }] : []),
          {
            label: days ? "Or by its last day" : `${symbol} has to ${way} today`,
            ...move(last.share),
          },
        ]}
      />
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="xl">
        <Lines
          items={[
            { label: "Gap between bid and ask", value: dollars(gap) },
            { label: "Fees to buy", value: fees ? dollars(fee) : "Not added" },
            { label: "Fees to sell", value: fees ? dollars(fee) : "Not added" },
            {
              label: fees ? "Total cost" : "Total before fees",
              value: dollars(total),
              total: true,
            },
          ]}
        />
        <DataTable
          across={2}
          columns={[
            {
              name: "If you sell",
              show: ({ after }) =>
                after === days ? "On its last day" : after ? "Halfway" : "Today",
              sub: ({ after }) => (after ? inDays(after) : undefined),
            },
            {
              name: `${symbol} needed`,
              number: true,
              show: ({ share: to }) => (to === null ? "–" : dollars(to)),
            },
            {
              name: "Move",
              number: true,
              show: ({ share: to }) => (to === null ? "–" : signedPercent((to / share - 1) * 100)),
            },
          ]}
          id={({ after }) => String(after)}
          label="Share price needed to break even"
          rows={evens}
        />
      </SimpleGrid>
      <Text c="dimmed" maw={760} size="xs" style={{ textWrap: "pretty" }}>
        {today
          ? "Before the last day, these are estimates that keep the gap and the expected movement as they are now. "
          : null}
        On the last day, it’s taken as sold for exactly what it would pay.
        {usualMove
          ? ` A usual day is a move of about ${dollars(usualMove)} either way, going by this option’s price${
              today?.share
                ? `, so getting even today takes about ${percent((Math.abs(today.share - share) / usualMove) * 100, 0)} of one`
                : ""
            }.`
          : null}
      </Text>
    </Stack>
  );
}

interface CostPanelProps {
  title: string;
  symbol: string;
  /** The bid is null when nobody is offering to buy. */
  quote: Omit<Quote, "bid"> & { bid: number | null };
  contracts: number;
  tools?: ReactNode;
  order?: number;
}

/** What getting in and out of one option costs, and how far its share must move to earn it back. */
export function CostPanel({ title, symbol, quote, contracts, tools, order }: CostPanelProps) {
  return (
    <Panel
      note="You buy at the ask and sell at the bid, so you start behind by the gap and the fees."
      order={order}
      title={title}
      tools={tools}
    >
      <CostAnswer contracts={contracts} quote={quote} symbol={symbol} />
    </Panel>
  );
}

/** The answer alone, for a panel that has more in it. */
export function CostAnswer({
  symbol,
  quote,
  contracts,
}: Pick<CostPanelProps, "symbol" | "quote" | "contracts">) {
  const fees = useFees();
  const { bid } = quote;
  return (
    <>
      {bid === null ? (
        <Text size="sm">
          Nobody is offering to buy this right now, so you might not be able to sell it again.
        </Text>
      ) : bid > quote.ask ? (
        <Text size="sm">The bid is above the ask, so one of them is wrong or out of date.</Text>
      ) : (
        <>
          <Cost contracts={contracts} fees={fees} quote={{ ...quote, bid }} symbol={symbol} />
          {looksOld({ ...quote, bid }) ? (
            <Text role="note" size="sm">
              This option costs less than it would pay right now, so its price or the share’s is
              probably out of date.
            </Text>
          ) : null}
        </>
      )}
      <FeesForm fees={fees} />
    </>
  );
}
