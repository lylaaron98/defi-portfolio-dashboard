"use client";

import { Button, Stack, Text, Title } from "@mantine/core";

export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <Stack align="flex-start" className="arrive" gap="md" maw={620}>
      <Title order={1}>This page didn’t load</Title>
      <Text>Something went wrong while drawing it. Try again, or pick another page.</Text>
      <Button radius="xl" onClick={reset}>
        Try again
      </Button>
    </Stack>
  );
}
