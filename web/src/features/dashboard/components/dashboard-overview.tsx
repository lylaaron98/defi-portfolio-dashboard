"use client";

import { AccountsAndCards } from "@/features/dashboard/components/accounts-and-cards";
import { DashboardStatCard } from "@/features/dashboard/components/dashboard-stat-card";
import { Dollars } from "@/features/dashboard/components/dollars";
import { ExchangeForm } from "@/features/dashboard/components/exchange-form";
import { MarketTickerCard } from "@/features/dashboard/components/market-ticker-card";
import { CASH, TOKENS } from "@/features/dashboard/lib/sample-wallet";
import { usePortfolio } from "@/features/portfolio/hooks/use-portfolio";
import type { PortfolioSummary } from "@/features/portfolio/types";
import { ConnectWalletButton } from "@/features/wallet/components/ConnectWalletButton";
import { useWallet } from "@/features/wallet/hooks/useWallet";
import {
  Badge,
  Box,
  Grid,
  Group,
  Paper,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type { CSSProperties } from "react";

const DEMO_SUMMARY: PortfolioSummary = {
  address: "0x1234...abcd",
  totalValueUsd: "22056.33",
  balances: [
    { token: "ETH", amount: "1.5", address: "0x1234...abcd" },
    { token: "BTC", amount: "0.3", address: "0x1234...abcd" },
    { token: "USDC", amount: "10000", address: "0x1234...abcd" },
  ],
  updatedAt: Date.now(),
};

function LoadingState() {
  return (
    <Stack gap="xl">
      <Skeleton height={32} radius="xl" width={220} />
      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
        <Skeleton height={120} radius="xl" />
        <Skeleton height={120} radius="xl" />
        <Skeleton height={120} radius="xl" />
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, md: 2, xl: 4 }} spacing="lg">
        <Skeleton height={220} radius="xl" />
        <Skeleton height={220} radius="xl" />
        <Skeleton height={220} radius="xl" />
        <Skeleton height={220} radius="xl" />
      </SimpleGrid>
    </Stack>
  );
}

export function DashboardOverview() {
  const wallet = useWallet();
  const queryAddress = wallet.address || DEMO_SUMMARY.address;
  const { data, isLoading } = usePortfolio(queryAddress);

  const summary = data ?? DEMO_SUMMARY;
  const coins = summary.balances.slice(0, 4).map(({ token, amount }) => {
    const sample = TOKENS[token] ?? TOKENS.USDC;
    // Rounded to the cent first, so the totals add up as shown
    const total = Math.round(Number(amount) * sample.price * 100) / 100;
    return {
      ...sample,
      label: token,
      holdings: `${Number(amount).toLocaleString("en-US")} ${token}`,
      total,
    };
  });
  // Added up from the coins below, so the totals always agree with them
  const crypto = coins.reduce((sum, coin) => sum + coin.total, 0);
  const total = crypto + CASH;

  if (isLoading) {
    return <LoadingState />;
  }

  return (
    <Stack gap="xl">
      <Group className="arrive" justify="space-between" wrap="wrap">
        <Stack gap={4}>
          <Group gap="sm">
            <Title order={1}>Wallet</Title>
            <Badge color="orange" radius="xl" size="lg" variant="light">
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
            background: "linear-gradient(180deg, rgba(17,18,20,0.96), rgba(17,18,20,0.84))",
            border: "1px solid rgba(255,255,255,0.06)",
            boxShadow: "0 24px 70px rgba(0,0,0,0.28)",
          } as CSSProperties
        }
      >
        <Stack gap="xl">
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="lg">
            <DashboardStatCard color="#ff9914" label="Total Balance" progress={100} value={total} />
            <DashboardStatCard
              color="#5c7cfa"
              label="Crypto"
              progress={(crypto / total) * 100}
              value={crypto}
            />
            <DashboardStatCard
              color="#ffd43b"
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
                  background: "rgba(255,255,255,0.02)",
                  border: "1px solid rgba(255,255,255,0.05)",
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
