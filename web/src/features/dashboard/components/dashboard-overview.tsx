"use client";

import { AccountsAndCards } from "@/features/dashboard/components/accounts-and-cards";
import { DashboardStatCard } from "@/features/dashboard/components/dashboard-stat-card";
import { Dollars } from "@/features/dashboard/components/dollars";
import { ExchangeForm } from "@/features/dashboard/components/exchange-form";
import { MarketTickerCard } from "@/features/dashboard/components/market-ticker-card";
import { CASH, TOKENS } from "@/features/dashboard/lib/sample-wallet";
import { ConnectWalletButton } from "@/features/wallet/components/ConnectWalletButton";
import { useWallet } from "@/features/wallet/hooks/useWallet";
import { Badge, Box, Grid, Group, Paper, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type { CSSProperties } from "react";

const BALANCES = [
  { token: "ETH", amount: 1.5 },
  { token: "BTC", amount: 0.3 },
  { token: "USDC", amount: 10_000 },
];

export function DashboardOverview() {
  const wallet = useWallet();
  const coins = BALANCES.map(({ token, amount }) => {
    const sample = TOKENS[token];
    // Rounded to the cent first, so the totals add up as shown
    const total = Math.round(amount * sample.price * 100) / 100;
    return {
      ...sample,
      label: token,
      holdings: `${amount.toLocaleString("en-US")} ${token}`,
      total,
    };
  });
  // Added up from the coins below, so the totals always agree with them
  const crypto = coins.reduce((sum, coin) => sum + coin.total, 0);
  const total = crypto + CASH;

  return (
    <Stack gap="xl">
      <Group className="arrive" justify="space-between" wrap="wrap">
        <Stack gap={4}>
          <Group gap="sm">
            <Title order={1}>Wallet</Title>
            <Badge radius="xl" size="lg" variant="light">
              Sample data
            </Badge>
          </Group>
          <Text c="dimmed" maw={620} size="sm">
            A trading-focused home view with balances, quick conversion controls, market snapshots,
            and payment rails. Every figure is made up, and connecting a wallet doesn’t change them.
          </Text>
        </Stack>

        {!wallet.address ? <ConnectWalletButton /> : null}
      </Group>

      <Paper
        className="glass-panel arrive"
        p={{ base: "lg", sm: "xl" }}
        radius="28px"
        style={
          {
            "--order": 1,
          } as CSSProperties
        }
      >
        <Stack gap="xl">
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="lg">
            <DashboardStatCard
              color="var(--app-accent)"
              label="Total Balance"
              progress={100}
              value={total}
            />
            <DashboardStatCard
              color="var(--app-eth)"
              label="Crypto"
              progress={(crypto / total) * 100}
              value={crypto}
            />
            <DashboardStatCard
              color="var(--app-fiat)"
              label="Fiat"
              progress={(CASH / total) * 100}
              value={CASH}
            />
          </SimpleGrid>

          <SimpleGrid cols={{ base: 1, sm: coins.length }} spacing="lg">
            {coins.map((coin) => (
              <Paper
                className="gloss-card card-hover-lift"
                key={coin.label}
                p="md"
                radius="xl"
                style={{
                  background: "rgb(var(--app-ink) / 0.03)",
                  border: "1px solid var(--app-border)",
                }}
              >
                <Stack gap={6}>
                  <Box
                    className="bar-grow"
                    h={4}
                    style={{
                      background: coin.color,
                      borderRadius: 999,
                      width: `${(coin.total / crypto) * 100}%`,
                    }}
                  />
                  <Text c="dimmed" size="sm">
                    {coin.label}
                  </Text>
                  <Text className="figures" fw={700} size="xl">
                    <Dollars value={coin.total} />
                  </Text>
                </Stack>
              </Paper>
            ))}
          </SimpleGrid>

          <Grid gap="lg">
            <Grid.Col span={{ base: 12, lg: 4 }}>
              <ExchangeForm />
            </Grid.Col>

            <Grid.Col span={{ base: 12, lg: 8 }}>
              <SimpleGrid cols={{ base: 1, sm: coins.length }} spacing="lg">
                {coins.map((coin) => (
                  <MarketTickerCard
                    change={coin.change}
                    color={coin.color}
                    holdings={coin.holdings}
                    key={coin.label}
                    label={coin.label}
                    price={coin.price}
                    sparkline={coin.sparkline}
                  />
                ))}
              </SimpleGrid>
            </Grid.Col>
          </Grid>
        </Stack>
      </Paper>

      <AccountsAndCards />
    </Stack>
  );
}
