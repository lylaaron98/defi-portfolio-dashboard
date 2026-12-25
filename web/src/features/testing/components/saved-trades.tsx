"use client";

import { type Column, DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { ROUTES } from "@/lib/constants/routes";
import { tabAddress } from "@/lib/constants/tabs";
import { amount, dollars, signedDollars, toneOf } from "@/lib/format";
import { Alert, Group, SegmentedControl, Select, Text } from "@mantine/core";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  GAP_NAMES,
  grouped,
  type SavedGap,
  type SavedResults,
  type SavedTrade,
} from "../lib/saved-results";
import { VERDICTS } from "../lib/trust";
import { groupTitle } from "./saved-results";

const FIRST = 20;

const KINDS = ["All", "Won", "Lost"] as const;
type Kind = (typeof KINDS)[number];

const timeInNewYork = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const leg = (price: number, lastTrade: number, word: string) => (
  <>
    {dollars(price)}
    <span style={{ color: "var(--app-muted)", display: "block", fontSize: "0.85em" }}>
      {word} {dollars(lastTrade)}
    </span>
  </>
);

const TRADE_COLUMNS: Column<SavedTrade>[] = [
  {
    name: "Trade",
    show: ({ name }) => name,
    sub: ({ bought, end }) => {
      const from = timeInNewYork.format(new Date(bought.at));
      if (!end) return `${from}, still held`;
      return `${from} to ${timeInNewYork.format(new Date(end.at))}${end.how === "expired" ? ", expired" : ""}`;
    },
  },
  {
    name: "Bought at",
    number: true,
    show: ({ bought }) => leg(bought.price, bought.lastTrade, "last trade"),
  },
  {
    name: "Ended at",
    number: true,
    show: ({ end }) =>
      end
        ? leg(end.price, end.lastTrade, end.how === "sold" ? "last trade" : "share at")
        : "Still held",
  },
  { name: "Quantity", number: true, wide: true, show: ({ quantity }) => amount(quantity) },
  {
    name: "Gap",
    number: true,
    wide: true,
    show: ({ gapCost }) => signedDollars(-gapCost),
  },
  { name: "Fees", number: true, wide: true, show: ({ fees }) => signedDollars(-fees) },
  {
    name: "Result",
    number: true,
    by: ({ gain }) => gain ?? 0,
    show: ({ gain }) => (gain === null ? "Not finished" : signedDollars(gain)),
    tone: ({ gain }) => toneOf(gain ?? 0),
  },
];

/** One that isn't finished, or whose gain isn't known, is only among all of them. */
const isKind = (kind: Kind, { gain }: SavedTrade) =>
  kind === "All" || (gain !== null && (kind === "Won") === gain > 0);

/** Every trade of a saved result, with the stored prices it used. */
export function SavedTrades({ results: { tests, open, problem } }: { results: SavedResults }) {
  const router = useRouter();
  const [loading, load] = useTransition();
  const [asked, setGap] = useState<SavedGap>();
  const [kind, setKind] = useState<Kind>("All");
  const detail = open && (open.details.find(({ gap }) => gap === asked) ?? open.details[0]);
  const shown = detail?.trades.filter((trade) => isKind(kind, trade)) ?? [];

  return (
    <>
      {problem ? (
        <Alert color="red" radius="lg" title="Can’t show every result" variant="light">
          {problem}
        </Alert>
      ) : null}
      {tests.length ? (
        <Group className="arrive" gap="md">
          <Select
            allowDeselect={false}
            aria-label="Whose trades"
            data={grouped(tests).map((group) => ({
              group: groupTitle(group[0]),
              items: group.map(({ number, rule }) => ({
                value: String(number),
                label: `Result ${number}, ${rule}`,
              })),
            }))}
            maw="100%"
            onChange={(number) =>
              number &&
              load(() =>
                router.push(tabAddress(ROUTES.TRADING, "trades", `result=${number}`), {
                  scroll: false,
                }),
              )
            }
            placeholder="Pick a result"
            radius="xl"
            size="md"
            value={open ? String(open.number) : null}
            w={340}
          />
          <Text c="dimmed" role="status" size="sm">
            {loading ? "Opening that result" : ""}
          </Text>
        </Group>
      ) : null}
      {open && detail ? (
        <Panel
          note={`Newest first, in New York time. Each price has the gap in it, with the stored trade it came from below.${
            detail.allTrades > detail.trades.length
              ? ` These are the latest ${amount(detail.trades.length)} of ${amount(detail.allTrades)}. To see them all, run make result NUMBER=${open.number} TRADES=yes.`
              : ""
          } How far to trust the result: ${VERDICTS[open.trust.verdict].name}.`}
          title="Every trade"
          tools={
            <Group gap="sm">
              {open.details.length > 1 ? (
                <SegmentedControl
                  aria-label="Trades with this gap"
                  data={open.details.map(({ gap }) => ({ value: gap, label: GAP_NAMES[gap] }))}
                  onChange={setGap}
                  radius="xl"
                  value={detail.gap}
                />
              ) : null}
              {detail.trades.length ? (
                <SegmentedControl
                  aria-label="Which trades"
                  data={[...KINDS]}
                  onChange={setKind}
                  radius="xl"
                  value={kind}
                />
              ) : null}
            </Group>
          }
        >
          {kind === "All" ? null : (
            <Text c="dimmed" role="status" size="sm">
              {amount(shown.length)} of {amount(detail.trades.length)} trades
            </Text>
          )}
          <DataTable<SavedTrade>
            columns={TRADE_COLUMNS}
            empty={detail.trades.length ? "None of its trades did." : "It never bought anything."}
            first={FIRST}
            id={({ name, bought }) => `${name} ${bought.at}`}
            key={detail.gap}
            label={`Trades by ${open.rule}`}
            rows={shown}
          />
        </Panel>
      ) : (
        <Panel title="Every trade">
          <Text size="sm">
            {tests.length
              ? "Pick a result to see its trades."
              : "They’ll show here once a rule has been tested."}
          </Text>
        </Panel>
      )}
    </>
  );
}
