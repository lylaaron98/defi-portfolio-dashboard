"use client";

import { Alert, Button, Divider, Group, PasswordInput, Stack } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { type Person, ROLE_NAMES } from "../lib/access";
import { SHORTEST_PASSWORD } from "../lib/password";
import { send } from "../lib/send";
import { RolePicker } from "./role-picker";

interface ChangeAccountProps {
  person: Person;
  onDone: (said: string) => void;
}

export function ChangeAccount({ person, onDone }: ChangeAccountProps) {
  const { id: userId, name, blocked } = person;
  const [role, setRole] = useState(person.role);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);

  const change = async (path: string, more: object, said: string) => {
    setBusy(true);
    const failed = await send(`admin/${path}`, { userId, ...more });
    setBusy(false);
    if (failed) setProblem(failed);
    else onDone(said);
  };
  const setPassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const newPassword = new FormData(event.currentTarget).get("newPassword");
    void change(
      "set-user-password",
      { newPassword },
      `${name} has a new password, and is signed out everywhere.`,
    );
  };

  return (
    <Stack gap="lg">
      {problem ? (
        <Alert color="red" radius="lg" role="alert" variant="light">
          {problem}
        </Alert>
      ) : null}
      <Stack align="flex-start" gap="md">
        <RolePicker onChange={setRole} value={role} />
        <Button
          disabled={busy || role === person.role}
          onClick={() => change("set-role", { role }, `${name} is now ${ROLE_NAMES[role].label}.`)}
          radius="xl"
        >
          Save role
        </Button>
      </Stack>
      <Divider />
      <form method="post" onSubmit={setPassword}>
        <Stack align="flex-start" gap="md">
          <PasswordInput
            autoComplete="new-password"
            description={`At least ${SHORTEST_PASSWORD} characters. It signs them out everywhere.`}
            label="New password"
            minLength={SHORTEST_PASSWORD}
            name="newPassword"
            radius="md"
            required
            visibilityToggleButtonProps={{ "aria-label": "Show or hide the password" }}
            w="100%"
            withAsterisk={false}
          />
          <Button disabled={busy} radius="xl" type="submit" variant="light">
            Set password
          </Button>
        </Stack>
      </form>
      <Divider />
      <Group gap="xs">
        <Button
          disabled={busy}
          onClick={() =>
            blocked
              ? change("unban-user", {}, `${name} can sign in again.`)
              : change("ban-user", {}, `${name} is blocked and signed out.`)
          }
          radius="xl"
          variant="light"
        >
          {blocked ? "Let them sign in again" : "Block"}
        </Button>
        <Button
          color="red"
          disabled={busy}
          onClick={() =>
            sure ? change("remove-user", {}, `${name}’s account is removed.`) : setSure(true)
          }
          radius="xl"
          variant="light"
        >
          {sure ? "Yes, remove this account" : "Remove"}
        </Button>
      </Group>
    </Stack>
  );
}
