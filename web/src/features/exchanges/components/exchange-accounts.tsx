"use client";

import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { amount, cents, decimal, dollars } from "@/lib/format";
import { Alert, Button, Skeleton, Stack, Text } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import type { ReactNode } from "react";
import type { ExchangeAccount, Held } from "../lib/exchanges";
import { useExchanges } from "../lib/use-exchanges";

const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const money = (value: number, currency: string) => `${decimal(value, 2)} ${currency}`;

/** The owner's own balances at exchanges, on their own computer. There are never samples here. */
export function ExchangeAccounts() {
  const { data, error, isFetching, refetch } = useExchanges();
  const again = (
    <Button
      leftSection={<IconRefresh aria-hidden size={16} />}
      loading={isFetching}
      onClick={() => void refetch()}
      radius="xl"
      size="xs"
      variant="light"
    >
      Refresh exchanges
    </Button>
  );

  // An older answer isn't shown beside a failure, because it would look like today's
  if (error) {
    return (
      <Panel title="On exchanges" tools={again}>
        <Problem>{error.message}</Problem>
      </Panel>
    );
  }
  if (!data) {
    return (
      <Panel title="On exchanges">
        <Skeleton aria-label="Reading your exchange balances" h={120} radius="lg" role="status" />
      </Panel>
    );
  }
  if (!data.accounts.length) {
    return (
      <Panel title="On exchanges">
        <Text size="sm">
          You can show real balances from: {data.possible.join(", ")}. It takes a key that can only
          read, which you type into .env yourself. The steps are in docs/exchanges.md.
        </Text>
      </Panel>
    );
  }
  return data.accounts.map((account) => (
    <Account account={account} key={account.name} tools={again} />
  ));
}

const Problem = ({ children }: { children: ReactNode }) => (
  <Alert color="red" radius="lg" role="alert" title="Can’t show these balances" variant="light">
    {children}
  </Alert>
);

function Account({ account, tools }: { account: ExchangeAccount; tools: ReactNode }) {
  const { name, problem, held } = account;
  return (
    <Panel
      note={held ? `Real balances, as of ${time.format(Date.parse(held.at))}.` : undefined}
      title={`In your ${name}`}
      tools={tools}
    >
      {held ? <Balances held={held} name={name} /> : <Problem>{problem ?? "No answer."}</Problem>}
    </Panel>
  );
}

function Balances({ held: { coins, cash, split }, name }: { held: Held; name: string }) {
  const rows = coins.map((coin) => ({
    ...coin,
    value: coin.price === null ? null : cents(coin.amount * coin.price),
  }));
  const priced = rows.flatMap(({ value }) => (value === null ? [] : [value]));
  const unpriced = rows.length - priced.length;
  const total = cents(priced.reduce((sum, value) => sum + value, 0));

  return (
    <Stack gap="lg">
      <Figures
        items={[
          {
            label: "Coins",
            value: priced.length || !unpriced ? dollars(total) : "No price",
            note: unpriced
              ? `Leaves out ${unpriced} ${unpriced === 1 ? "coin" : "coins"} with no price`
              : undefined,
          },
          ...cash.map((each) => ({
            label: `Cash, ${each.currency}`,
            value: money(each.amount, each.currency),
          })),
        ]}
      />
      <DataTable
        across={3}
        columns={[
          { name: "Coin", show: (coin) => coin.name },
          {
            name: "Amount",
            number: true,
            // A tiny balance isn't nothing, so it never rounds down to a plain 0
            show: (coin) => (coin.amount < 1e-8 ? "Under 0.00000001" : amount(coin.amount, 8)),
          },
          {
            name: "Price",
            number: true,
            // Rounding to the cent would show a coin worth less than one as free
            show: ({ price }) =>
              price === null ? "No price" : price < 1 ? `$${amount(price, 8)}` : dollars(price),
          },
          {
            name: "Value",
            number: true,
            by: ({ value }) => value ?? -Infinity,
            show: ({ value }) => (value === null ? "No price" : dollars(value)),
          },
        ]}
        empty="No coins."
        id={(coin) => coin.name}
        label={`Coins in your ${name}`}
        rows={rows}
      />
      {split.length ? (
        <div>
          <Text fw={600} size="sm">
            By product, in its own figures
          </Text>
          <Text c="dimmed" mb="xs" size="sm">
            This can include coins you’ve locked away to earn, which the table above may leave out.
            It isn’t added to the total.
          </Text>
          {split.map((each) => (
            <Text className="figures" key={each.name} size="sm">
              {each.name}: {money(each.amount, each.currency)}
            </Text>
          ))}
        </div>
      ) : null}
    </Stack>
  );
}
