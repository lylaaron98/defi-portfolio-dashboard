"use client";

import { Alert, Button, PasswordInput, Stack, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { send } from "../lib/send";

export function LoginForm({ next }: { next: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { email, password } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setProblem(null);
    const failed = await send("sign-in/email", { email, password });
    // A full load, so nothing drawn for the last person is left over
    if (!failed) return window.location.assign(next);
    setProblem(failed);
    setBusy(false);
  };

  return (
    // Posting keeps the password out of the address if this is pressed before the page is ready
    <form method="post" onSubmit={signIn}>
      <Stack gap="md">
        <TextInput
          autoComplete="username"
          autoFocus
          label="Email"
          name="email"
          radius="md"
          required
          size="md"
          type="email"
          withAsterisk={false}
        />
        <PasswordInput
          autoComplete="current-password"
          label="Password"
          name="password"
          radius="md"
          required
          size="md"
          visibilityToggleButtonProps={{ "aria-label": "Show or hide the password" }}
          withAsterisk={false}
        />
        {problem ? (
          <Alert color="red" radius="lg" role="alert" variant="light">
            {problem}
          </Alert>
        ) : null}
        <Button fullWidth loading={busy} mt="xs" radius="xl" size="md" type="submit">
          Sign in
        </Button>
      </Stack>
    </form>
  );
}
