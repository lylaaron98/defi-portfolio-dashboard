"use client";

import { LineChart, type Mark } from "@/components/charts/line-chart";
import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { SubPages } from "@/components/page/sub-pages";
import { demoTests } from "@/features/demo/lib/demo-books";
import { NOT_SAVED } from "@/features/own-figures/components/entry-form";
import { type PriceSymbol, SYMBOLS } from "@/features/prices/lib/chart-data";
import { down, scaleFor } from "@/features/prices/lib/scale";
import { ROUTES } from "@/lib/constants/routes";
import {
  amount,
  dollars,
  fullDay,
  signedDollars,
  signedPercent,
  toneOf,
  weekday,
} from "@/lib/format";
import { Button, Chip, Group, SegmentedControl, Select, Slider, Stack, Text } from "@mantine/core";
import { IconPlayerPauseFilled, IconPlayerPlayFilled } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { minuteEnd, OPENING_MINUTES, openingRange, volumeByPrice, vwap } from "../lib/levels";
import { type Order, PRACTICE, SHARES, standing, tradesFrom } from "../lib/practice";
import type { Session } from "../lib/types";
import { PracticeRecord } from "./practice-record";
import classes from "./replay-page.module.css";

const SPEEDS = [
  { value: "2", label: "Slow" },
  { value: "10", label: "Normal" },
  { value: "40", label: "Fast" },
];

const SHOWN = ["VWAP", "Day before", "Opening range", "Volume by price", "Rule trades"] as const;
type Shown = (typeof SHOWN)[number];

const TIMES = [60, 150, 240, 330].map((index) => ({ index, text: minuteEnd(index - 1) }));

/** One day, a minute at a time. Everything here is worked out from `seen` alone. */
function Replay({ session, demo }: { session: Session; demo: boolean }) {
  const { minutes, before, symbol } = session;
  const last = minutes.length - 1;
  const [now, setNow] = useState(OPENING_MINUTES + 15);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState("10");
  const [shown, setShown] = useState<string[]>(["VWAP", "Volume by price", "Rule trades"]);
  const [orders, setOrders] = useState<Order[]>([]);
  /** What became of the last trades kept in the demo. */
  const [kept, setKept] = useState("");
  const running = playing && now < last;
  const has = (name: Shown) => shown.includes(name);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(
      () => setNow((minute) => Math.min(minute + 1, last)),
      1000 / Number(speed),
    );
    return () => clearInterval(timer);
  }, [running, speed, last]);

  /** Going back undoes the orders placed after that minute, so none was placed knowing the future. */
  const goTo = (minute: number) => {
    setPlaying(false);
    setNow(minute);
    setOrders((placed) => placed.filter(({ seen }) => seen <= minute));
  };

  const seen = minutes.slice(0, now + 1);
  const price = seen[now].close;
  const opening = openingRange(seen);
  const levels = [
    ...(has("Day before")
      ? [
          { name: "Day before, high", value: before.high },
          { name: "Day before, low", value: before.low },
          { name: "Day before, close", value: before.close },
        ]
      : []),
    ...(has("Opening range") && opening
      ? [
          { name: "Opening high", value: opening.high },
          { name: "Opening low", value: opening.low },
        ]
      : []),
  ];
  const average = vwap(seen);
  const closes = seen.map(({ close }) => close);
  const scale = scaleFor([...closes, ...average, ...levels.map(({ value }) => value)]);

  const practice = standing(orders, minutes, now);
  const ruleMarks = has("Rule trades")
    ? session.trades.flatMap(({ boughtAt, soldAt }): Mark[] => [
        { index: boughtAt - 1, value: minutes[boughtAt - 1].close, side: "buy" },
        { index: soldAt - 1, value: minutes[soldAt - 1].close, side: "sell" },
      ])
    : [];
  const marks: Mark[] = [
    ...ruleMarks.filter(({ index }) => index <= now),
    ...practice.fills.map(({ index, price: value, side }) => ({ index, value, side, own: true })),
  ];

  const volumes = volumeByPrice(seen);
  const most = Math.max(...volumes.map(({ volume }) => volume));
  const place = (side: Order["side"]) => {
    setKept("");
    setOrders((placed) => [...placed, { seen: now, side }]);
  };
  /** Moves them to Trading in the demo account, so the same trades can't be kept twice. */
  const keep = () => {
    if (!demoTests.add("trades", tradesFrom(practice.fills, session))) return setKept(NOT_SAVED);
    setOrders([]);
    setKept(`Kept in your practice record, and on Trading in the demo under ${PRACTICE}.`);
  };

  return (
    <>
      <Panel
        note="What comes next stays hidden until its minute has ended, for you and for a rule."
        title={`${symbol} on ${fullDay(session.day)}`}
      >
        <div className={classes.head}>
          <div>
            <div className={classes.now}>{dollars(price)}</div>
            <div className={classes.since}>
              <b data-tone={toneOf((price / before.close - 1) * 100)}>
                {signedPercent((price / before.close - 1) * 100)}
              </b>{" "}
              since the day before
              {has("VWAP") ? `, VWAP ${dollars(average[now])}` : ""}
            </div>
          </div>
          <Chip.Group multiple onChange={setShown} value={shown}>
            <Group gap="xs">
              {SHOWN.map((name) => (
                <Chip key={name} radius="xl" size="xs" value={name} variant="light">
                  {name}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        </div>

        <LineChart
          at={(index) => `${minuteEnd(index)} New York`}
          behind={
            has("Volume by price") ? (
              <div aria-hidden className={classes.volumes}>
                {volumes.map(({ from, to, volume }) => (
                  <div
                    key={from}
                    style={{
                      top: `${down(scale, to)}%`,
                      height: `calc(${down(scale, from) - down(scale, to)}% - 2px)`,
                      width: `${(volume / most) * 24}%`,
                    }}
                  />
                ))}
              </div>
            ) : null
          }
          count={minutes.length}
          dates={TIMES}
          format={dollars}
          label={`${symbol} price so far`}
          levels={levels}
          marks={marks}
          scale={scale}
          series={[
            { name: "Price", values: closes },
            ...(has("VWAP") ? [{ name: "VWAP", values: average, plain: true }] : []),
          ]}
          still
        />

        <div className={classes.controls}>
          <Group gap="sm" wrap="nowrap">
            <Button
              leftSection={
                running ? (
                  <IconPlayerPauseFilled aria-hidden size={14} />
                ) : (
                  <IconPlayerPlayFilled aria-hidden size={14} />
                )
              }
              onClick={() => {
                if (now >= last) goTo(0);
                setPlaying(!running);
              }}
              radius="xl"
              w={110}
            >
              {running ? "Pause" : "Play"}
            </Button>
          </Group>
          <Slider
            label={null}
            max={last}
            min={0}
            onChange={goTo}
            size={4}
            thumbLabel="Time of day"
            thumbSize={18}
            thumbProps={{ "aria-valuetext": minuteEnd(now) }}
            value={now}
          />
          <div className={classes.clock}>{minuteEnd(now)}</div>
        </div>
        <SegmentedControl
          aria-label="Speed"
          data={SPEEDS}
          onChange={setSpeed}
          radius="xl"
          style={{ alignSelf: "flex-start" }}
          value={speed}
        />
      </Panel>

      <Panel
        note={`Each order is for ${SHARES} made-up shares and fills at the start of the next minute. It costs a $1 fee and a cent a share. Going back in time undoes later orders.`}
        order={2}
        title="Practise on this day"
      >
        <div className={classes.orders}>
          <Button disabled={now >= last} onClick={() => place("buy")} radius="xl">
            Buy {SHARES}
          </Button>
          <Button
            disabled={now >= last}
            onClick={() => place("sell")}
            radius="xl"
            variant="outline"
          >
            Sell {SHARES}
          </Button>
          <Button
            disabled={!orders.length}
            onClick={() => setOrders([])}
            radius="xl"
            variant="subtle"
          >
            Start over
          </Button>
          {demo ? (
            <Button
              disabled={!practice.fills.length || practice.waiting || practice.holding !== 0}
              onClick={keep}
              radius="xl"
              variant="light"
            >
              Keep in demo
            </Button>
          ) : null}
          <Text c="dimmed" role="status" size="sm">
            {kept
              ? kept
              : now >= last
                ? "The day has ended."
                : practice.waiting
                  ? "Your order fills when the next minute starts."
                  : demo && practice.holding !== 0
                    ? "Close your position to keep these trades in the demo."
                    : "Practice only. Nothing is sent anywhere."}
          </Text>
        </div>
        <Figures
          items={[
            {
              label: "Result so far",
              value: signedDollars(practice.result),
              tone: toneOf(practice.result),
              note: "After costs",
            },
            {
              label: "Shares held",
              value: amount(practice.holding),
              note: practice.holding < 0 ? "Sold before buying" : undefined,
            },
            { label: "Orders filled", value: String(practice.fills.length) },
          ]}
        />
        {practice.fills.length ? (
          <DataTable
            columns={[
              { name: "Order", show: ({ side }) => (side === "buy" ? "Bought" : "Sold") },
              { name: "Time", show: ({ index }) => minuteEnd(index - 1) },
              { name: "Shares", number: true, show: () => SHARES },
              { name: "Price", number: true, show: ({ price: paid }) => dollars(paid) },
            ]}
            id={({ number }) => String(number)}
            label="Your practice orders"
            rows={practice.fills.map((fill, number) => ({ ...fill, number }))}
          />
        ) : null}
      </Panel>
    </>
  );
}

interface ReplayPageProps {
  session: Session;
  source: string | null;
  /** True in the demo account, which can keep practice trades. */
  demo?: boolean;
}

export function ReplayPage({ session, source, demo = false }: ReplayPageProps) {
  const router = useRouter();
  const [loading, load] = useTransition();
  const { symbol, day, days } = session;
  const open = (nextSymbol: PriceSymbol, nextDay: string) =>
    load(() => router.push(`${ROUTES.REPLAY}?symbol=${nextSymbol}&day=${nextDay}`));

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Replay">
        Watch a past day unfold a minute at a time, and try your own trades on it.
      </PageHead>
      <SubPages
        label="Replay"
        page={ROUTES.REPLAY}
        parts={{
          replay: (
            <>
              <Group align="flex-end" className="arrive" gap="md">
                <SegmentedControl
                  aria-label="Share"
                  data={[...SYMBOLS]}
                  onChange={(next) => open(next, day)}
                  radius="xl"
                  size="md"
                  value={symbol}
                />
                <Select
                  allowDeselect={false}
                  aria-label="Day"
                  data={days.map((each) => ({
                    value: each,
                    label: `${weekday(each)} ${each.slice(0, 4)}`,
                  }))}
                  onChange={(next) => next && open(symbol, next)}
                  radius="xl"
                  searchable
                  size="md"
                  value={day}
                  w={210}
                />
                <Text c="dimmed" role="status" size="sm">
                  {loading ? "Opening that day" : ""}
                </Text>
              </Group>
              <Replay demo={demo} key={`${symbol} ${day}`} session={session} />
            </>
          ),
          record: <PracticeRecord demo={demo} />,
        }}
      />
    </Stack>
  );
}
