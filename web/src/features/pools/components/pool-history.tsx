"use client";

import { LineChart, spread } from "@/components/charts/line-chart";
import { Panel } from "@/components/page/panel";
import { amount, dollars, fullDay, shortDay, shortDollars, wholeDollars } from "@/lib/format";
import { SegmentedControl } from "@mantine/core";
import { useState } from "react";
import { pairOf, type PoolTrading } from "../lib/pools";

/** Coins meant to be worth one dollar each. */
const DOLLAR_COINS = ["USDC", "USDT"];

/** One pool's price or trading, day by day. */
export function PoolHistory({ pool }: { pool: PoolTrading }) {
  const [show, setShow] = useState("price");
  const [first, second] = pool.tokens;
  const price = show === "price";
  const inDollars = DOLLAR_COINS.includes(second);
  const format = (value: number) =>
    !price ? dollars(value) : inDollars ? dollars(value) : `${amount(value, 3)} ${second}`;
  return (
    <Panel
      note={price ? `What one ${first} was worth in ${second}.` : "Everything traded each day."}
      order={3}
      title={`${pairOf(pool)}, last ${pool.days.length} days`}
      tools={
        <SegmentedControl
          aria-label="What to show"
          data={[
            { value: "price", label: "Price" },
            { value: "volume", label: "Volume" },
          ]}
          onChange={setShow}
          radius="xl"
          value={show}
        />
      }
    >
      <LineChart
        at={(index) => fullDay(pool.days[index].day)}
        axis={!price ? shortDollars : inDollars ? wholeDollars : (value) => amount(value, 2)}
        dates={spread(pool.days.length, (index) => shortDay(pool.days[index].day))}
        format={format}
        height={240}
        key={`${pool.id} ${show}`}
        label={`${pairOf(pool)} ${show}`}
        series={[
          {
            name: price ? "Price" : "Volume",
            values: pool.days.map((day) => (price ? day.price : day.volume)),
          },
        ]}
      />
    </Panel>
  );
}
