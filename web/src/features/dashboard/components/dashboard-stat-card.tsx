"use client";

import { Box, Progress, Stack, Text } from "@mantine/core";

interface DashboardStatCardProps {
  label: string;
  value: string;
  color: string;
  progress?: number;
}

export function DashboardStatCard({ label, value, color, progress }: DashboardStatCardProps) {
  return (
    <Stack gap={8}>
      <Text c="dimmed" fw={500} size="sm">
        {label}
      </Text>
      <Text fw={700} size="1.9rem">
        {value}
      </Text>
      {typeof progress === "number" ? (
        <Box>
          <Progress
            aria-label={`${label} share of total`}
            value={progress}
            color={color}
            radius="xl"
            size="xs"
          />
        </Box>
      ) : null}
    </Stack>
  );
}
