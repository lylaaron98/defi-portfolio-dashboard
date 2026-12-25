"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { PasswordPanel } from "@/features/accounts/components/password-panel";
import { type MenuPlace, setMenuPlace, useMenuPlace } from "@/features/dashboard/lib/menu-place";
import { BackupPanel } from "@/features/own-figures/components/backup-panel";
import { ThemeSwitch } from "@/features/theme/components/theme-switch";
import { Group, SegmentedControl, Stack, Text, Title } from "@mantine/core";

const PLACES: { value: MenuPlace; label: string }[] = [
  { value: "open", label: "Side" },
  { value: "rail", label: "Narrow" },
  { value: "dock", label: "Bottom" },
];

const SOURCES = [
  {
    name: "Past share prices",
    feeds: "Markets",
    state: "Shows when the app runs on your own computer with npm run local",
  },
  {
    name: "Live share prices",
    feeds: "Markets",
    state: "Shows there too, once you’ve signed in to read prices",
  },
  { name: "Option prices", feeds: "Options, Trading", state: "Not built yet" },
  { name: "Futures prices", feeds: "Futures", state: "Not built yet" },
  { name: "Test results", feeds: "Trading, Replay", state: "Not built yet" },
  { name: "Gap report", feeds: "Price data", state: "Not built yet" },
  {
    name: "Holdings and simulations you add",
    feeds: "Portfolio, Trading",
    state: "Shows once you add some, on this device only",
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
    state: "Shows when the app runs on your own computer, while the news collector is running",
  },
];

export function SettingsPage({ signedIn = false }: { signedIn?: boolean }) {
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
      {signedIn ? <PasswordPanel order={2} /> : null}
      <BackupPanel order={signedIn ? 3 : 2} />
      <Panel
        note="Until a source is connected, its pages show made-up figures and say so. Keys and passwords never go in this app’s pages."
        order={signedIn ? 4 : 3}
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
