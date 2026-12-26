"use client";

import { inNewYork, momentOf } from "@/features/news/lib/new-york";
import { Button, Menu } from "@mantine/core";
import { IconBellOff } from "@tabler/icons-react";
import { FOR_NOW } from "../lib/monitors";

const HOUR = 3_600_000;

export const muteFor = {
  hour: () => Date.now() + HOUR,
  /** Midnight in New York, when that market's day is over. */
  tomorrow: () => momentOf(inNewYork(Date.now() + 24 * HOUR).day, "00:00"),
  now: () => FOR_NOW,
};

export function MuteMenu({ about, onMute }: { about: string; onMute: (until: number) => void }) {
  return (
    <Menu position="bottom-start" radius="lg">
      <Menu.Target>
        <Button
          aria-label={`Mute: ${about}`}
          leftSection={<IconBellOff aria-hidden size={16} />}
          radius="xl"
          variant="light"
        >
          Mute
        </Button>
      </Menu.Target>
      <Menu.Dropdown bg="var(--app-raised)">
        <Menu.Item onClick={() => onMute(muteFor.hour())}>For 1 hour</Menu.Item>
        <Menu.Item onClick={() => onMute(muteFor.tomorrow())}>
          Until tomorrow, New York time
        </Menu.Item>
        <Menu.Item onClick={() => onMute(muteFor.now())}>Until I turn it back on</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
