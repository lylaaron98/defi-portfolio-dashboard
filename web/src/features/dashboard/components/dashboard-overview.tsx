"use client";

import { DashboardStatCard } from "@/features/dashboard/components/dashboard-stat-card";
import { MarketTickerCard } from "@/features/dashboard/components/market-ticker-card";
import { usePortfolio } from "@/features/portfolio/hooks/use-portfolio";
import { useWallet } from "@/features/wallet/hooks/useWallet";
import type { PortfolioSummary } from "@/features/portfolio/types";
import { Alert, Box, Paper, SimpleGrid, Skeleton, Stack, Text, Title } from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";

const DEMO_SUMMARY: PortfolioSummary = {
  address: "0x1234...abcd",
  totalValueUsd: "76676.72",
  balances: [
    { token: "BTC", amount: "1.63", address: "0x1234...abcd" },
    { token: "ETH", amount: "20.6", address: "0x1234...abcd" },
    { token: "BNB", amount: "43.9", address: "0x1234...abcd" },
    { token: "XRP", amount: "30000", address: "0x1234...abcd" },
  ],
  updatedAt: Date.now(),
};

const tokenMeta: Record<string, { color: string; price: number; sparkline: number[] }> = {
  BTC: { color: "#f59f00", price: 30742.7, sparkline: [32, 28, 30, 26, 29, 34, 31, 35] },
  ETH: { color: "#5c7cfa", price: 1889.01, sparkline: [24, 18, 17, 16, 14, 15, 23, 20] },
  BNB: { color: "#ffd43b", price: 595.41, sparkline: [15, 12, 14, 19, 24, 20, 21, 22] },
  XRP: { color: "#00b4ff", price: 0.47, sparkline: [19, 15, 14, 13, 10, 18, 15, 14] },
  USDC: { color: "#51cf66", price: 1, sparkline: [10, 10, 10, 10, 10, 10, 10, 10] },
};

const SAMPLE_CASH = 100000;

const paymentCards = [
  {
    label: "Visa",
    holder: "Primary treasury",
    digits: "4541",
    gradient: "linear-gradient(135deg, #5c677d, #edf2f4)",
  },
  {
    label: "Visa",
    holder: "Operations reserve",
    digits: "1572",
    gradient: "linear-gradient(135deg, #ffa94d, #e9fac8)",
  },
  {
    label: "American Express",
    holder: "Marketing spend",
    digits: "1147",
    gradient: "linear-gradient(135deg, #ff8787, #f3d9fa)",
  },
  {
    label: "Discover",
    holder: "Discovery fund",
    digits: "5651",
    gradient: "linear-gradient(135deg, #20c997, #c3fae8)",
  },
];

function currency(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(amount);
}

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
  const holdings = summary.balances.map((balance) => {
    const meta = tokenMeta[balance.token] ?? tokenMeta.USDC;
    // Rounded to the cent first, so the totals add up as shown
    const total = Math.round(Number(balance.amount) * meta.price * 100) / 100;
    return { balance, meta, total };
  });
  // Added up from the coins below, so the totals always agree with them
  const cryptoBalance = holdings.reduce((sum, holding) => sum + holding.total, 0);
  const totalBalance = cryptoBalance + SAMPLE_CASH;
  const assets = holdings.map(({ balance, meta, total }) => {
    return {
      color: meta.color,
      holdings: `${balance.amount} ${balance.token}`,
      label: balance.token,
      price: currency(meta.price),
      share: totalBalance > 0 ? (total / totalBalance) * 100 : 0,
      sparkline: meta.sparkline,
      total: currency(total),
    };
  });

  const heroAssets = assets.slice(0, 4);

  if (isLoading) {
    return <LoadingState />;
  }

  return (
    <Stack gap="xl">
      <Stack gap={4}>
        <Title order={1}>Wallet</Title>
        <Text c="dimmed" maw={620} size="sm">
          Balances, holdings and prices in one place.
        </Text>
      </Stack>

      <Alert
        color="orange"
        icon={<IconInfoCircle size={18} />}
        radius="xl"
        title="Sample data"
        variant="light"
      >
        Every balance, price, chart and card on this page is made up. Connecting a wallet doesn’t
        change them.
      </Alert>

      <Paper
        className="glass-panel"
        p="xl"
        radius="28px"
        style={{
          background: "linear-gradient(180deg, rgba(17,18,20,0.96), rgba(17,18,20,0.84))",
          border: "1px solid rgba(255,255,255,0.06)",
          boxShadow: "0 24px 70px rgba(0,0,0,0.28)",
        }}
      >
        <Stack gap="xl">
          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
            <DashboardStatCard
              color="#ff9914"
              label="Total Balance"
              progress={100}
              value={currency(totalBalance)}
            />
            <DashboardStatCard
              color="#5c7cfa"
              label="Crypto"
              progress={(cryptoBalance / totalBalance) * 100}
              value={currency(cryptoBalance)}
            />
            <DashboardStatCard
              color="#ffd43b"
              label="Cash"
              progress={(SAMPLE_CASH / totalBalance) * 100}
              value={currency(SAMPLE_CASH)}
            />
          </SimpleGrid>

          <SimpleGrid cols={{ base: 1, md: 2, xl: 4 }} spacing="lg">
            {heroAssets.map((asset) => (
              <Paper
                className="gloss-card card-hover-lift"
                key={asset.label}
                p="md"
                radius="xl"
                style={{
                  background: "rgba(255,255,255,0.02)",
                  border: "1px solid rgba(255,255,255,0.05)",
                }}
              >
                <Stack gap={6}>
                  <Box
                    h={4}
                    style={{
                      background: asset.color,
                      borderRadius: 999,
                      width: `${Math.max(asset.share, 18)}%`,
                    }}
                  />
                  <Text c="dimmed" size="sm">
                    {asset.label}
                  </Text>
                  <Text fw={700} size="xl">
                    {asset.total}
                  </Text>
                </Stack>
              </Paper>
            ))}
          </SimpleGrid>

          <SimpleGrid cols={{ base: 1, md: 2, xl: 4 }} spacing="lg">
            {heroAssets.map((asset) => (
              <MarketTickerCard
                color={asset.color}
                holdings={asset.holdings}
                key={asset.label}
                label={asset.label}
                price={asset.price}
                sparkline={asset.sparkline}
              />
            ))}
          </SimpleGrid>
        </Stack>
      </Paper>

      <Paper
        className="glass-panel"
        p="xl"
        radius="28px"
        style={{
          background: "linear-gradient(180deg, rgba(17,18,20,0.98), rgba(17,18,20,0.84))",
          border: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        <Stack gap="lg">
          <Text fw={700} size="lg">
            Accounts and cards
          </Text>

          <SimpleGrid cols={{ base: 1, sm: 2, xl: 4 }} spacing="lg">
            {paymentCards.map((card) => (
              <Paper
                className="gloss-card card-hover-lift"
                key={card.digits}
                p="lg"
                radius="xl"
                style={{
                  background: card.gradient,
                  color: "#101114",
                  minHeight: 152,
                }}
              >
                <Stack h="100%" justify="space-between">
                  <Text fw={800}>{card.label}</Text>
                  <Stack gap={4}>
                    <Text fw={600} size="sm">
                      {card.holder}
                    </Text>
                    <Text fw={800}>Debit •••• {card.digits}</Text>
                  </Stack>
                </Stack>
              </Paper>
            ))}
          </SimpleGrid>
        </Stack>
      </Paper>
    </Stack>
  );
}
