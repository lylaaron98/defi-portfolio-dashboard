"use client";

import { Dollars } from "@/features/dashboard/components/dollars";
import { Box, Group, Progress, Stack, Text } from "@mantine/core";

interface DashboardStatCardProps {
  label: string;
  value: number;
  color: string;
  progress: number;
}

export function DashboardStatCard({ label, value, color, progress }: DashboardStatCardProps) {
  return (
    <Stack gap={8}>
      <Text c="dimmed" fw={500} size="sm">
        {label}
      </Text>
      <Text className="figures" fw={700} size="1.9rem">
        <Dollars value={value} />
      </Text>
      <Progress
        aria-label={`${label} share of total`}
        classNames={{ section: "bar-grow" }}
        color={color}
        radius="xl"
        size="xs"
        value={progress}
      />
      <Group gap={6} wrap="nowrap">
        <Box h={8} style={{ background: color, borderRadius: 999 }} w={8} />
        <Text c="dimmed" size="xs">
          Sample allocation
        </Text>
      </Group>
    </Stack>
  );
}
