"use client";

import { Panel } from "@/components/page/panel";
import { getStretch } from "@/features/prices/hooks/use-candles";
import { ShareSearch } from "@/features/prices/components/share-search";
import { sampleCandles } from "@/features/prices/lib/sample-prices";
import { type Bar, isSample, SYMBOLS } from "@/features/prices/lib/chart-data";
import { SIZES } from "@/features/prices/lib/candles";
import { strategy, STRATEGY_NAMES, type StrategyName } from "@/features/prices/lib/strategies";
import {
  Alert,
  Button,
  Group,
  SegmentedControl,
  Switch,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useDeferredValue, useId, useMemo, useState } from "react";
import type { Board } from "../lib/board";
import { basisOf, canWarn, preview } from "../lib/check";
import { demoEnd, LATER } from "../lib/demo";
import {
  CANDLES,
  fits,
  type Kind,
  labelOf,
  LEVEL_NAMES,
  LEVELS,
  type Monitor,
  MOVES,
  PERCENTS,
  type Rule,
  ruleSchema,
  WINDOWS,
} from "../lib/monitors";
import { readyAgain } from "../lib/show";
import { PreviewPanel } from "./preview-panel";
import classes from "./signals.module.css";

const KINDS: { kind: Kind; label: string; about: string }[] = [
  { kind: "price", label: "Price", about: "Crosses a price you pick" },
  { kind: "move", label: "Move", about: "Rises or falls a lot" },
  { kind: "level", label: "Level", about: "VWAP, yesterday, opening" },
  { kind: "strategy", label: "Strategy", about: "A signal from the chart" },
];

interface Filled {
  symbol: string;
  kind: Kind;
  way: "above" | "below";
  price: string;
  move: "falls" | "rises" | "either";
  percent: string;
  minutes: string;
  level: string;
  strategy: StrategyName;
  side: "buy" | "sell";
  size: string;
  warn: boolean;
  hourly: boolean;
}

const EMPTY: Filled = {
  symbol: "QQQ",
  kind: "move",
  way: "above",
  price: "",
  move: "falls",
  percent: "0.5",
  minutes: "30",
  level: "vwap",
  strategy: "averages",
  side: "buy",
  size: "5m",
  warn: true,
  hourly: false,
};

function filledFrom({ symbol, rule, warn, hourly }: Monitor): Filled {
  const base = { ...EMPTY, symbol, kind: rule.kind, warn, hourly };
  if (rule.kind === "price") return { ...base, way: rule.way, price: String(rule.price) };
  if (rule.kind === "level") return { ...base, way: rule.way, level: rule.level };
  if (rule.kind === "strategy") return { ...base, ...rule };
  return { ...base, move: rule.way, percent: String(rule.percent), minutes: String(rule.minutes) };
}

/** Null until every part can be used. */
function ruleFrom(filled: Filled): Rule | null {
  const { kind, way, move, strategy: name, side, size, level } = filled;
  const parts = {
    price: { way, price: Number(filled.price.replace(/[$,\s]/g, "") || NaN) },
    move: { way: move, percent: Number(filled.percent), minutes: Number(filled.minutes) },
    level: { way, level },
    strategy: { strategy: name, side, size },
  }[kind];
  const read = ruleSchema.safeParse({ kind, ...parts });
  return read.success ? read.data : null;
}

/** Past prices to try it on: the made-up ones in the demo, or those of the person's own source. */
function usePast(demo: boolean, symbol: string, rule: Rule | null) {
  const base = (rule && basisOf(rule)) ?? "5";
  const asked = useQuery({
    queryKey: ["monitor-candles", symbol, base],
    queryFn: async ({ signal }): Promise<{ bars: Bar[]; readAt: number }> => ({
      bars: (await getStretch(symbol, base, null, signal)).bars,
      readAt: Date.now() / 1000,
    }),
    enabled: !demo,
    retry: false,
    staleTime: 4 * 60_000,
  });
  const sample = useMemo(
    () =>
      demo && isSample(symbol)
        ? { bars: sampleCandles(symbol, base).bars, readAt: demoEnd() + LATER }
        : undefined,
    [demo, symbol, base],
  );
  return demo
    ? { data: sample }
    : { data: asked.data, error: asked.error, loading: asked.isPending };
}

function Pick({
  label,
  value,
  onPick,
  children,
}: {
  label: string;
  value: string;
  onPick: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <select aria-label={label} onChange={(event) => onPick(event.target.value)} value={value}>
      {children}
    </select>
  );
}

const options = (all: Record<string, string>) =>
  Object.entries(all).map(([value, text]) => (
    <option key={value} value={value}>
      {text}
    </option>
  ));

interface MonitorFormProps {
  demo: boolean;
  /** The one being changed, or null for a new one. */
  monitor: Monitor | null;
  change: Board["change"];
  onDone: () => void;
}

export function MonitorForm({ demo, monitor, change, onDone }: MonitorFormProps) {
  const [filled, setFilled] = useState<Filled>(monitor ? filledFrom(monitor) : EMPTY);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const priceNote = useId();
  const { symbol, kind, warn, hourly } = filled;
  const set = (some: Partial<Filled>) => setFilled((before) => ({ ...before, ...some }));
  const rule = ruleFrom(filled);
  const past = usePast(demo, symbol, rule);
  const last = past.data?.bars[past.data.bars.length - 1]?.[4];

  // Going through five days of prices takes a moment, and typing shouldn't wait for it
  const settled = useDeferredValue(JSON.stringify(rule));
  const found = useMemo(() => {
    const parsed = JSON.parse(settled) as Rule | null;
    if (!parsed || !past.data) return null;
    return preview({ rule: parsed, warn: false, hourly }, past.data.bars, past.data.readAt);
  }, [settled, past.data, hourly]);

  const finish = async (order: Parameters<Board["change"]>[0]) => {
    setBusy(true);
    const problem = await change(order);
    setBusy(false);
    setFailed(problem);
    if (!problem) onDone();
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTried(true);
    if (!rule) {
      event.currentTarget.querySelector<HTMLElement>("[data-price]")?.focus();
      return;
    }
    void finish({
      do: "save",
      monitor: {
        id: monitor?.id ?? crypto.randomUUID(),
        on: monitor?.on ?? true,
        mutedUntil: monitor?.mutedUntil ?? null,
        symbol,
        rule,
        warn: warn && canWarn(rule),
        hourly,
      },
    });
  };
  const warns = rule ? canWarn(rule) : kind === "price";
  const wrong = kind === "price" && !rule && (tried || filled.price !== "");

  const sentence = {
    price: (
      <>
        <Pick
          label="Direction"
          onPick={(way) => set({ way: way as Filled["way"] })}
          value={filled.way}
        >
          {options({ above: "rises above", below: "falls below" })}
        </Pick>{" "}
        ${" "}
        <input
          aria-describedby={wrong ? priceNote : undefined}
          aria-invalid={wrong || undefined}
          aria-label="Price in US dollars"
          autoComplete="off"
          data-price
          inputMode="decimal"
          onChange={(event) => set({ price: event.target.value })}
          value={filled.price}
        />
      </>
    ),
    move: (
      <>
        <Pick
          label="Direction"
          onPick={(move) => set({ move: move as Filled["move"] })}
          value={filled.move}
        >
          {options({ ...MOVES, either: "moves either way" })}
        </Pick>{" "}
        <Pick label="How much" onPick={(percent) => set({ percent })} value={filled.percent}>
          {PERCENTS.map((each) => (
            <option key={each} value={each}>
              {each}%
            </option>
          ))}
        </Pick>{" "}
        within{" "}
        <Pick label="How long" onPick={(minutes) => set({ minutes })} value={filled.minutes}>
          {options(WINDOWS)}
        </Pick>
      </>
    ),
    level: (
      <>
        <Pick
          label="Direction"
          onPick={(way) => set({ way: way as Filled["way"] })}
          value={filled.way}
        >
          {options({ above: "crosses above", below: "crosses below" })}
        </Pick>{" "}
        <Pick label="Level" onPick={(level) => set({ level })} value={filled.level}>
          {LEVEL_NAMES.map((name) => (
            <option key={name} value={name}>
              {LEVELS[name]}
            </option>
          ))}
        </Pick>
      </>
    ),
    strategy: (
      <>
        gives a{" "}
        <Pick
          label="Which signal"
          onPick={(side) => set({ side: side as Filled["side"] })}
          value={filled.side}
        >
          {options({ buy: "buy", sell: "sell" })}
        </Pick>{" "}
        signal from{" "}
        <Pick
          label="Strategy"
          onPick={(next) => {
            const name = next as StrategyName;
            const size = filled.size as (typeof CANDLES)[number];
            set({ strategy: name, size: fits(name, size) ? size : "5m" });
          }}
          value={filled.strategy}
        >
          {STRATEGY_NAMES.map((name) => (
            <option key={name} value={name}>
              {labelOf(name)}
            </option>
          ))}
        </Pick>{" "}
        on{" "}
        <Pick label="Candles" onPick={(size) => set({ size })} value={filled.size}>
          {CANDLES.filter((size) => fits(filled.strategy, size)).map((size) => (
            <option key={size} value={size}>
              {SIZES[size].minutes}-minute
            </option>
          ))}
        </Pick>{" "}
        candles
      </>
    ),
  }[kind];

  return (
    <form className={classes.form} noValidate onSubmit={save}>
      <Panel title="Tell me when">
        {demo ? (
          <SegmentedControl
            aria-label="Share"
            data={[...SYMBOLS]}
            onChange={(next) => set({ symbol: next })}
            radius="xl"
            style={{ alignSelf: "flex-start" }}
            value={symbol}
          />
        ) : (
          <ShareSearch
            label="Look up another US share or fund"
            onPick={(share) => set({ symbol: share.symbol })}
          />
        )}
        <div aria-label="What to watch" className={classes.kinds} role="group">
          {KINDS.map(({ kind: each, label, about }) => (
            <UnstyledButton
              aria-pressed={kind === each}
              className={classes.kind}
              key={each}
              onClick={() =>
                set({
                  kind: each,
                  // Somewhere near the price is a better start than an empty box
                  price: each === "price" && !filled.price && last ? last.toFixed(2) : filled.price,
                })
              }
            >
              {label}
              <span>{about}</span>
            </UnstyledButton>
          ))}
        </div>
        <div>
          <div className={classes.sentence}>
            <b translate="no">{symbol}</b> {sentence}
          </div>
          {wrong ? (
            <Text c="var(--app-loss)" id={priceNote} role="alert" size="sm">
              Type a price above zero, such as 120.50.
            </Text>
          ) : null}
        </div>
        {kind === "strategy" ? (
          <Text c="dimmed" size="sm">
            {strategy(filled.strategy).about} {filled.side === "buy" ? "Buy" : "Sell"} means{" "}
            {strategy(filled.strategy)[filled.side]}. It’s a textbook rule to look at, not advice.
          </Text>
        ) : null}
        <Text c="dimmed" size="sm">
          {rule ? readyAgain(rule) : "It alerts once, then waits until the price goes back."}
        </Text>
        <div>
          {warns ? (
            <label className={classes.switch}>
              <span>
                <Text fw={600} size="sm">
                  Warn me when it’s close
                </Text>
                <Text c="dimmed" size="xs">
                  Within 0.5% of the limit
                </Text>
              </span>
              <Switch
                checked={warn}
                onChange={(event) => set({ warn: event.currentTarget.checked })}
                size="md"
              />
            </label>
          ) : null}
          <label className={classes.switch}>
            <span>
              <Text fw={600} size="sm">
                At most once an hour
              </Text>
              <Text c="dimmed" size="xs">
                For limits that are crossed often
              </Text>
            </span>
            <Switch
              checked={hourly}
              onChange={(event) => set({ hourly: event.currentTarget.checked })}
              size="md"
            />
          </label>
        </div>
        {failed ? (
          <Alert color="red" radius="lg" role="alert" variant="light">
            {failed}
          </Alert>
        ) : null}
        {monitor ? (
          <Group>
            <Button
              color="red"
              disabled={busy}
              onClick={() => (sure ? void finish({ do: "remove", id: monitor.id }) : setSure(true))}
              radius="xl"
              variant="light"
            >
              {sure ? "Yes, remove it" : "Remove"}
            </Button>
          </Group>
        ) : null}
      </Panel>
      <PreviewPanel
        found={found}
        loading={past.loading === true}
        monitor={rule && { symbol, rule }}
        problem={past.error?.message}
      />
      <div className={classes.actions}>
        <Button loading={busy} radius="xl" size="md" type="submit">
          Save monitor
        </Button>
        <Button disabled={busy} onClick={onDone} radius="xl" size="md" variant="subtle">
          Cancel
        </Button>
      </div>
    </form>
  );
}
