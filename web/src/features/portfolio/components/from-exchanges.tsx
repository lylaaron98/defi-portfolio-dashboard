"use client";

import type { useExchanges } from "@/features/exchanges/lib/use-exchanges";
import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";

const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** Which exchanges are in the total and which aren't, so a total that's missing one never looks whole. */
export function FromExchanges({
  data,
  error,
  isFetching,
  refetch,
}: ReturnType<typeof useExchanges>) {
  if (!data && !error) {
    return (
      <Text c="dimmed" role="status" size="sm">
        Reading your exchange balances. They aren’t in the total yet.
      </Text>
    );
  }
  // After a failure an older answer may still be around, and it isn't in the total
  const accounts = error ? [] : (data?.accounts ?? []);
  if (!error && !accounts.length) return null;
  const read = accounts.flatMap(({ name, held }) => (held ? [{ name, at: held.at }] : []));
  const problems = error
    ? [{ name: "Your exchanges", problem: error.message }]
    : accounts.flatMap(({ name, problem, held }) =>
        held ? [] : [{ name, problem: problem ?? "No answer." }],
      );
  return (
    <Stack gap="sm">
      {problems.map(({ name, problem }) => (
        <Alert
          color="red"
          key={name}
          radius="lg"
          role="alert"
          title={`Not in the total: ${name}`}
          variant="light"
        >
          {problem}
        </Alert>
      ))}
      <Group gap="sm" justify="space-between">
        <Text c="dimmed" size="sm" style={{ flex: "1 1 16rem" }}>
          {read.length
            ? `Includes ${read
                .map(({ name, at }) => `your ${name}, read ${time.format(Date.parse(at))}`)
                .join(", and ")}. Coins locked away to earn may not be included.`
            : null}
        </Text>
        <Button
          leftSection={<IconRefresh aria-hidden size={16} />}
          loading={isFetching}
          onClick={() => void refetch()}
          radius="xl"
          size="xs"
          variant="light"
        >
          Refresh exchanges
        </Button>
      </Group>
    </Stack>
  );
}
