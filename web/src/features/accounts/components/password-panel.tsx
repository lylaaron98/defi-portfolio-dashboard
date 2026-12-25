"use client";

import { Panel } from "@/components/page/panel";
import { Button, Group, PasswordInput, SimpleGrid, Text } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { SHORTEST_PASSWORD } from "../lib/password";
import { send } from "../lib/send";

const TOGGLE = { "aria-label": "Show or hide the password" };

export function PasswordPanel({ order }: { order: number }) {
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const change = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const { currentPassword, newPassword } = Object.fromEntries(new FormData(form));
    setBusy(true);
    const failed = await send("change-password", {
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    });
    setBusy(false);
    setSaid(
      failed
        ? { text: failed, bad: true }
        : { text: "Your password is changed. Your other devices are signed out." },
    );
    if (!failed) form.reset();
  };

  return (
    <Panel
      note="Changing it signs you out everywhere except here."
      order={order}
      title="Your password"
    >
      <form method="post" onSubmit={change}>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
          <PasswordInput
            autoComplete="current-password"
            label="Current password"
            name="currentPassword"
            radius="md"
            required
            visibilityToggleButtonProps={TOGGLE}
            withAsterisk={false}
          />
          <PasswordInput
            autoComplete="new-password"
            label={`New password, at least ${SHORTEST_PASSWORD} characters`}
            minLength={SHORTEST_PASSWORD}
            name="newPassword"
            radius="md"
            required
            visibilityToggleButtonProps={TOGGLE}
            withAsterisk={false}
          />
        </SimpleGrid>
        <Group mt="lg">
          <Button loading={busy} radius="xl" type="submit" variant="light">
            Change password
          </Button>
          <Text c={said?.bad ? "var(--app-loss)" : undefined} role="status" size="sm">
            {said?.text}
          </Text>
        </Group>
      </form>
    </Panel>
  );
}
