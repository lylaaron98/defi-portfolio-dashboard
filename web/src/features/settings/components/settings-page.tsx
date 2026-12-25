"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { PasswordPanel } from "@/features/accounts/components/password-panel";
import { type MenuPlace, setMenuPlace, useMenuPlace } from "@/features/dashboard/lib/menu-place";
import { DemoPanel } from "@/features/demo/components/demo-panel";
import { BackupPanel } from "@/features/own-figures/components/backup-panel";
import { ConnectPanel } from "@/features/prices/components/connect-panel";
import type { Connection, Outcome } from "@/features/prices/lib/connection";
import { ThemeSwitch } from "@/features/theme/components/theme-switch";
import { Group, SegmentedControl, Stack, Text, Title } from "@mantine/core";
import { InstallPanel } from "./install-panel";

const PLACES: { value: MenuPlace; label: string }[] = [
  { value: "open", label: "Side" },
  { value: "rail", label: "Narrow" },
  { value: "dock", label: "Bottom" },
];

const SOURCES = [
  {
    name: "Past share prices",
    feeds: "Markets",
    state:
      "Shows on your own computer with npm run local, or on the live site once you connect a source",
  },
  {
    name: "Live share prices",
    feeds: "Markets",
    state: "Shows in both places, once you’ve signed in to read prices",
  },
  { name: "Option prices", feeds: "Options, Trading", state: "Not built yet" },
  { name: "Futures prices", feeds: "Futures", state: "Not built yet" },
  { name: "Test results", feeds: "Trading, Replay", state: "Not built yet" },
  { name: "Gap report", feeds: "Price data", state: "Not built yet" },
  {
    name: "Holdings and simulations you add",
    feeds: "Portfolio, Trading",
    state: "Shows in your real account once you add some, on this device only",
  },
  {
    name: "Holdings read from the blockchain",
    feeds: "Wallet",
    state: "Shows when the app runs on your own computer, once you’ve added a public address",
  },
  {
    name: "Pool prices",
    feeds: "Liquidity pools",
    state: "Shows when the app runs on your own computer, once some are downloaded",
  },
  {
    name: "Official releases",
    feeds: "News",
    state:
      "Shows in both places. Company filings and arrival times need the collector on your own computer",
  },
];

interface SettingsProps {
  signedIn?: boolean;
  /** Null for anyone who can't connect a price source here. */
  connection?: Connection | null;
  outcome?: Outcome | null;
}

export function SettingsPage({
  signedIn = false,
  connection = null,
  outcome = null,
}: SettingsProps) {
  const place = useMenuPlace();
  return (
    <Stack gap="xl">
      <Stack className="arrive" gap={4}>
        <Title order={1}>Settings</Title>
        <Text c="dimmed" size="sm">
          How the app looks on this device, and where each page gets its figures.
        </Text>
      </Stack>
      <Panel title="Look">
        <Group justify="space-between">
          <div>
            <Text fw={600}>Day or night</Text>
            <Text c="dimmed" size="sm">
              Turns the whole app light or dark.
            </Text>
          </div>
          <ThemeSwitch />
        </Group>
        <Group justify="space-between" visibleFrom="md">
          <div>
            <Text fw={600}>Menu</Text>
            <Text c="dimmed" size="sm">
              Where it sits on a wide screen. A phone always has it at the bottom.
            </Text>
          </div>
          <SegmentedControl
            aria-label="Where the menu sits"
            data={PLACES}
            onChange={setMenuPlace}
            radius="xl"
            value={place}
          />
        </Group>
      </Panel>
      <InstallPanel order={2} />
      {connection ? <ConnectPanel connection={connection} order={3} outcome={outcome} /> : null}
      {signedIn ? <PasswordPanel order={3} /> : null}
      <DemoPanel order={signedIn ? 4 : 3} />
      <BackupPanel order={signedIn ? 5 : 4} />
      <Panel
        note="Until a source is connected, a page’s figures are made up and say so. Your real account never shows made-up money. Keys and passwords never go in this app’s pages."
        order={signedIn ? 6 : 5}
        title="Where figures come from"
      >
        <DataTable
          columns={[
            { name: "Source", show: ({ name }) => name },
            { name: "Pages", show: ({ feeds }) => feeds },
            { name: "State", show: ({ state }) => state },
          ]}
          id={({ name }) => name}
          label="Sources"
          rows={SOURCES}
        />
      </Panel>
    </Stack>
  );
}
