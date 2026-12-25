"use client";

import { Alert, Button, PasswordInput, Stack, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { Role } from "../lib/access";
import { SHORTEST_PASSWORD } from "../lib/password";
import { send } from "../lib/send";
import { RolePicker } from "./role-picker";

export function AddAccount({ onDone }: { onDone: (said: string) => void }) {
  const [role, setRole] = useState<Role>("viewer");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { name, email, password } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    const failed = await send("admin/create-user", { name, email, password, role });
    setBusy(false);
    if (failed) setProblem(failed);
    else onDone(`${name} can sign in now.`);
  };

  return (
    <form method="post" onSubmit={add}>
      <Stack gap="md">
        <TextInput autoComplete="off" label="Name" name="name" radius="md" required />
        <TextInput
          autoComplete="off"
          label="Email"
          name="email"
          radius="md"
          required
          type="email"
        />
        <PasswordInput
          autoComplete="new-password"
          description={`At least ${SHORTEST_PASSWORD} characters. Tell them yourself, and ask them to change it in Settings.`}
          label="First password"
          minLength={SHORTEST_PASSWORD}
          name="password"
          radius="md"
          required
          visibilityToggleButtonProps={{ "aria-label": "Show or hide the password" }}
        />
        <RolePicker onChange={setRole} value={role} />
        {problem ? (
          <Alert color="red" radius="lg" role="alert" variant="light">
            {problem}
          </Alert>
        ) : null}
        <Button loading={busy} radius="xl" type="submit">
          Add
        </Button>
      </Stack>
    </form>
  );
}
