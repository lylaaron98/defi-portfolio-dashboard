"use client";

import { Alert, Button, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { useWalletChange } from "../lib/use-wallet";
import { looksSecret, SECRET_WARNING } from "../lib/wallet";

/** The box for a public address. A private key pasted by mistake never leaves the page. */
export function AddressForm() {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [warning, setWarning] = useState("");
  const change = useWalletChange();

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (looksSecret(address) || looksSecret(name)) {
      setName("");
      setAddress("");
      return setWarning(SECRET_WARNING);
    }
    setWarning("");
    change.mutate(
      { add: { name, address } },
      {
        onSuccess: () => {
          setName("");
          setAddress("");
        },
      },
    );
  };

  const problem = warning || change.error?.message;
  return (
    <form noValidate onSubmit={save}>
      <Stack gap="md">
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
          <TextInput
            autoComplete="off"
            label="Public address"
            name="address"
            onChange={(event) => setAddress(event.currentTarget.value)}
            placeholder="0x…"
            radius="md"
            spellCheck={false}
            value={address}
          />
          <TextInput
            autoComplete="off"
            label="Name, if you like"
            name="name"
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder="Main wallet"
            radius="md"
            value={name}
          />
        </SimpleGrid>
        {problem ? (
          <Alert color="red" radius="lg" role="alert" variant="light">
            {problem}
          </Alert>
        ) : null}
        <div>
          <Button disabled={!address.trim()} loading={change.isPending} radius="xl" type="submit">
            Add address
          </Button>
        </div>
        <Text c="dimmed" size="sm">
          Ethereum only for now. The address is kept in your private folder, and sent to PublicNode
          to look up its balances. Never enter a private key or recovery phrase.
        </Text>
      </Stack>
    </form>
  );
}
