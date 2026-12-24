"use client";

import { ConnectWalletButton } from "@/features/wallet/components/ConnectWalletButton";
import { useWallet } from "@/features/wallet/hooks/useWallet";
import { ROUTES } from "@/lib/constants/routes";
import {
  AppShell,
  Avatar,
  Box,
  Burger,
  Group,
  NavLink,
  ScrollArea,
  Stack,
  Text,
  ThemeIcon,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  IconBrandDatabricks,
  IconBuildingBank,
  IconChartArcs,
  IconChartBar,
  IconDroplets,
  IconLayoutGrid,
  IconReceipt2,
  IconShoppingCart,
  IconWallet,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";

const primaryNav = [
  { label: "Markets", href: ROUTES.MARKETS, icon: IconChartArcs },
  { label: "Trading", href: ROUTES.TRADING, icon: IconShoppingCart },
  { label: "Wallet", href: ROUTES.WALLET, icon: IconWallet },
  { label: "Loans", href: ROUTES.LOANS, icon: IconBuildingBank },
  { label: "Vaults", href: ROUTES.VAULTS, icon: IconLayoutGrid },
  { label: "Portfolio", href: ROUTES.PORTFOLIO, icon: IconChartBar },
  { label: "Liquidity Pools", href: ROUTES.LIQUIDITY_POOLS, icon: IconDroplets },
  { label: "Swap", href: ROUTES.SWAP, icon: IconReceipt2 },
];

function WalletIdentity() {
  const wallet = useWallet();
  const identity = wallet.address
    ? `${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)}`
    : "No wallet connected";

  return (
    <Group gap="sm" wrap="nowrap">
      <Avatar color="orange" radius="xl" variant="filled">
        {wallet.address ? wallet.address.slice(2, 4).toUpperCase() : "PF"}
      </Avatar>
      <Stack gap={0} visibleFrom="sm">
        <Text fw={700} size="sm">
          {wallet.address ? "Connected wallet" : "Guest"}
        </Text>
        <Text c="dimmed" size="xs">
          {identity}
        </Text>
      </Stack>
    </Group>
  );
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [opened, { toggle, close }] = useDisclosure(false);

  return (
    <AppShell
      header={{ height: 88 }}
      navbar={{
        width: 278,
        breakpoint: "md",
        collapsed: { mobile: !opened },
      }}
      padding="lg"
      styles={{
        main: {
          background: "transparent",
        },
      }}
    >
      <AppShell.Navbar
        p="md"
        style={{
          background: "rgba(15,16,20,0.92)",
          borderInlineEnd: "1px solid rgba(255,255,255,0.06)",
          backdropFilter: "blur(18px)",
        }}
      >
        <Stack gap="lg" h="100%">
          <Group justify="space-between" wrap="nowrap">
            <Group gap="sm" wrap="nowrap">
              <ThemeIcon color="orange" radius="md" size={42} variant="gradient">
                <IconBrandDatabricks size={24} />
              </ThemeIcon>
              <Stack gap={0}>
                <Text fw={800} size="xl">
                  PulseFi
                </Text>
                <Text c="dimmed" size="xs">
                  Trading cockpit
                </Text>
              </Stack>
            </Group>
          </Group>

          <ScrollArea offsetScrollbars scrollbarSize={4} type="never">
            <Stack gap="sm">
              {primaryNav.map((item) => {
                const Icon = item.icon;
                // The dashboard's front page shows the wallet too
                const active =
                  pathname === item.href ||
                  (item.href === ROUTES.WALLET && pathname === ROUTES.DASHBOARD);

                return (
                  <NavLink
                    active={active}
                    aria-current={active ? "page" : undefined}
                    className="side-nav-link"
                    component={Link}
                    fw={600}
                    href={item.href}
                    onClick={close}
                    prefetch={false}
                    key={`${item.label}-${item.href}`}
                    label={item.label}
                    leftSection={<Icon size={20} stroke={1.5} />}
                    style={{
                      borderRadius: 12,
                      padding: "12px 16px",
                      transition:
                        "transform 180ms ease, box-shadow 220ms ease, background-color 180ms ease, color 180ms ease",
                      backgroundColor: active
                        ? "rgba(255, 153, 20, 0.2)"
                        : "rgba(255, 255, 255, 0.01)",
                      color: active ? "#ff8c00" : "#d6dae0",
                      border: active
                        ? "1px solid rgba(255, 173, 51, 0.35)"
                        : "1px solid transparent",
                      boxShadow: active
                        ? "inset 0 1px 0 rgba(255,255,255,0.08), 0 10px 24px rgba(0,0,0,0.28)"
                        : "none",
                    }}
                    variant={active ? "filled" : "subtle"}
                  />
                );
              })}
            </Stack>
          </ScrollArea>
        </Stack>
      </AppShell.Navbar>

      <AppShell.Header
        px="lg"
        className="glass-shell-header"
        style={{
          background: "linear-gradient(180deg, rgba(11,12,16,0.82), rgba(11,12,16,0.58))",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          backdropFilter: "blur(24px) saturate(118%)",
        }}
      >
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Group gap="md" wrap="nowrap">
            <Burger
              aria-expanded={opened}
              aria-label={opened ? "Close menu" : "Open menu"}
              hiddenFrom="md"
              onClick={toggle}
              opened={opened}
              size="sm"
            />
          </Group>

          <Group gap="sm" wrap="nowrap">
            <ConnectWalletButton />
            <WalletIdentity />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Main>
        <Box className="dashboard-stage">
          <Box className="dashboard-orb dashboard-orb-left" />
          <Box className="dashboard-orb dashboard-orb-right" />
          <Box className="dashboard-frame">{children}</Box>
        </Box>
      </AppShell.Main>
    </AppShell>
  );
}
