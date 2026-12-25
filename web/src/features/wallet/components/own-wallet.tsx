"use client";

import { ShareList } from "@/components/charts/share-list";
import { DataTable } from "@/components/page/data-table";
import { Figures } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { amount, cents, dollars } from "@/lib/format";
import { Alert, Anchor, Button, Grid, Group, Skeleton, Stack, Text } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { useState } from "react";
import { useWallet, useWalletChange } from "../lib/use-wallet";
import type { Holdings, Wallet } from "../lib/wallet";
import { AddressForm } from "./address-form";

const ABOUT =
  "What your public addresses hold on Ethereum. This page only looks. It can’t move anything.";
const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** The owner's own balances, on their own computer. Samples only show until an address is added. */
export function OwnWallet() {
  const { data, error, isFetching, refetch } = useWallet();

  // An older answer isn't shown beside a failure, because it would look like today's
  if (error || !data) {
    return (
      <Stack gap="xl">
        <PageHead source={error ? "nowhere yet" : "your own addresses"} title="Wallet">
          {ABOUT}
        </PageHead>
        {error ? (
          <Alert
            color="red"
            radius="lg"
            role="alert"
            title="Can’t show your balances"
            variant="light"
          >
            <Stack align="flex-start" gap="sm">
              {error.message}
              <Button loading={isFetching} onClick={() => void refetch()} radius="xl" size="xs">
                Try again
              </Button>
            </Stack>
          </Alert>
        ) : (
          <Skeleton aria-label="Reading your balances" h={260} radius="28px" role="status" />
        )}
      </Stack>
    );
  }

  if (!data.holdings) {
    return (
      <DashboardOverview>
        <Panel
          note="Add a public address to see its real balances here instead of the samples below."
          title="Show your own wallet"
        >
          {data.ready ? (
            <AddressForm />
          ) : (
            <Text size="sm">
              First choose a private folder, so your address has somewhere safe to go. Set
              PRIVATE_DIR in .env, then start the app again. The steps are in docs/backups.md.
            </Text>
          )}
        </Panel>
      </DashboardOverview>
    );
  }

  return (
    <Stack gap="xl">
      <PageHead
        source={`${data.holdings.source}, with prices from ${data.holdings.pricesFrom}`}
        title="Wallet"
        tools={
          <Button
            leftSection={<IconRefresh aria-hidden size={16} />}
            loading={isFetching}
            onClick={() => void refetch()}
            radius="xl"
            variant="light"
          >
            Refresh
          </Button>
        }
      >
        {ABOUT}
      </PageHead>
      <Balances holdings={data.holdings} />
      <Addresses wallets={data.wallets} />
    </Stack>
  );
}

function Balances({ holdings: { at, block, coins, lookedFor } }: { holdings: Holdings }) {
  const priced = coins.flatMap(({ name, value }) => (value === null ? [] : [{ name, value }]));
  const unpriced = coins.length - priced.length;
  const total = cents(priced.reduce((sum, { value }) => sum + value, 0));

  return (
    <>
      <Panel
        note={`As of ${time.format(Date.parse(at))}, at block ${block.toLocaleString("en-US")}.`}
        title="Total value"
      >
        <Figures
          items={[
            {
              label: "Now",
              value: priced.length || !unpriced ? dollars(total) : "No price",
              note: unpriced
                ? `Leaves out ${unpriced} ${unpriced === 1 ? "coin" : "coins"} with no price`
                : undefined,
            },
          ]}
        />
      </Panel>
      <Grid gap="lg">
        {total > 0 ? (
          <Grid.Col span={{ base: 12, lg: 4 }}>
            <Panel order={2} title="Where it sits">
              <ShareList parts={priced} />
            </Panel>
          </Grid.Col>
        ) : null}
        <Grid.Col span={{ base: 12, lg: total > 0 ? 8 : 12 }}>
          <Panel
            note={`Only these are looked for: ${lookedFor.join(", ")}. You can add others in wallets.toml.`}
            order={2}
            title="What you hold"
          >
            <DataTable
              across={3}
              columns={[
                { name: "Coin", show: ({ name }) => name },
                {
                  name: "Amount",
                  number: true,
                  // A tiny balance isn't nothing, so it never rounds down to a plain 0
                  show: (coin) =>
                    coin.amount < 1e-8 ? "Under 0.00000001" : amount(coin.amount, 8),
                },
                {
                  name: "Price",
                  number: true,
                  show: ({ price }) => (price === null ? "No price" : dollars(price)),
                },
                {
                  name: "Value",
                  number: true,
                  by: ({ value }) => value ?? -Infinity,
                  show: ({ value }) => (value === null ? "No price" : dollars(value)),
                },
              ]}
              empty="These addresses hold none of them."
              id={({ address }) => address ?? "ETH"}
              label="Balances"
              rows={coins}
            />
          </Panel>
        </Grid.Col>
      </Grid>
    </>
  );
}

function Addresses({ wallets }: { wallets: Wallet["wallets"] }) {
  const change = useWalletChange();
  const [sure, setSure] = useState("");

  return (
    <Panel order={3} title="Your addresses">
      <Stack gap="lg">
        {wallets.map(({ name, address, value }) => (
          <Group gap="md" justify="space-between" key={address}>
            <div style={{ minWidth: 0 }}>
              <Text fw={600}>{name}</Text>
              <Text c="dimmed" size="sm" style={{ overflowWrap: "anywhere" }}>
                {address}
              </Text>
              <Anchor
                c="var(--app-accent)"
                href={`https://etherscan.io/address/${address}`}
                rel="noreferrer"
                size="sm"
                target="_blank"
                underline="always"
              >
                Check on Etherscan<span className="only-heard">, {name}</span>
              </Anchor>
            </div>
            <Group gap="md">
              <Text className="figures" fw={600}>
                {dollars(value)}
              </Text>
              <Button
                aria-label={sure === address ? `Yes, remove ${name}` : `Remove ${name}`}
                color="red"
                loading={change.isPending && sure === address}
                onClick={() =>
                  sure === address ? change.mutate({ remove: address }) : setSure(address)
                }
                radius="xl"
                size="compact-sm"
                variant="light"
              >
                {sure === address ? "Yes, remove it" : "Remove"}
              </Button>
            </Group>
          </Group>
        ))}
        {change.error ? (
          <Alert color="red" radius="lg" role="alert" variant="light">
            {change.error.message}
          </Alert>
        ) : null}
        <AddressForm />
      </Stack>
    </Panel>
  );
}
