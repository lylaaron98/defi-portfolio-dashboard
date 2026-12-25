import { Stack, Text, Title } from "@mantine/core";

/** Checking real prices takes a few seconds the first time. */
export default function Loading() {
  return (
    <Stack gap={4}>
      <Title order={1}>Price data</Title>
      <Text c="dimmed" role="status" size="sm">
        Checking what’s stored…
      </Text>
    </Stack>
  );
}
