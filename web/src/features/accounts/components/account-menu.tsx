"use client";

import { ROUTES } from "@/lib/constants/routes";
import { Avatar, Group, Menu, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconLogout, IconSettings } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import { type Account, ROLE_NAMES } from "../lib/access";
import { send } from "../lib/send";

export function AccountMenu({ account: { name, email, role } }: { account: Account }) {
  const [problem, setProblem] = useState<string | null>(null);

  const signOut = async () => {
    const failed = await send("sign-out");
    // A full load, so nothing drawn for this person is left over
    if (!failed) window.location.assign(ROUTES.LOGIN);
    setProblem(failed);
  };

  return (
    <Menu position="bottom-end" radius="lg" width={240}>
      <Menu.Target>
        <UnstyledButton aria-label={`Your account, ${name}`}>
          <Group gap="sm" wrap="nowrap">
            <Avatar color="champagne" radius="xl" variant="filled">
              {name.slice(0, 2).toUpperCase()}
            </Avatar>
            <Stack gap={0} visibleFrom="sm">
              <Text fw={700} maw={140} size="sm" truncate>
                {name}
              </Text>
              <Text c="dimmed" size="xs">
                {ROLE_NAMES[role].label}
              </Text>
            </Stack>
          </Group>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown bg="var(--app-raised)">
        <Menu.Label style={{ overflowWrap: "anywhere" }}>{email}</Menu.Label>
        <Menu.Item
          component={Link}
          href={ROUTES.SETTINGS}
          leftSection={<IconSettings aria-hidden size={16} />}
        >
          Settings
        </Menu.Item>
        <Menu.Item
          closeMenuOnClick={false}
          leftSection={<IconLogout aria-hidden size={16} />}
          onClick={signOut}
        >
          Sign out
        </Menu.Item>
        {problem ? (
          <Text c="var(--app-loss)" p="xs" role="alert" size="sm">
            {problem}
          </Text>
        ) : null}
      </Menu.Dropdown>
    </Menu>
  );
}
