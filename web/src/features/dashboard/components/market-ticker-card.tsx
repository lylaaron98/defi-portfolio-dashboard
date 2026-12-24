"use client";

import { Dollars } from "@/features/dashboard/components/dollars";
import { Box, Group, Paper, Stack, Text } from "@mantine/core";

interface MarketTickerCardProps {
  change: number;
  color: string;
  holdings: string;
  label: string;
  price: number;
  sparkline: number[];
}

function buildSparkline(points: number[]) {
  const width = 120;
  const height = 48;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const range = Math.max(max - min, 1);

  return points
    .map((point, index) => {
      const x = (index / (points.length - 1 || 1)) * width;
      const y = height - ((point - min) / range) * height;
      return `${index === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}

export function MarketTickerCard({
  change,
  color,
  holdings,
  label,
  price,
  sparkline,
}: MarketTickerCardProps) {
  const changeColor = change > 0 ? "var(--app-gain)" : change < 0 ? "var(--app-loss)" : "dimmed";

  return (
    <Paper
      p="lg"
      radius="xl"
      style={{
        background:
          "linear-gradient(180deg, rgb(var(--app-ink) / 0.04), rgb(var(--app-ink) / 0.02))",
        border: "1px solid var(--app-border)",
        minHeight: 230,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <Stack gap="md" h="100%" justify="space-between">
        <Stack gap={4}>
          <Text c="dimmed" fw={600} size="sm">
            {label}
          </Text>
          <div className="fit-price">
            <Text className="figures" fw={700}>
              <Dollars value={price} />
            </Text>
          </div>
          <Text c={changeColor} fw={600} size="sm">
            {change > 0 ? "+" : ""}
            {change.toFixed(2)}%
          </Text>
        </Stack>

        <Box>
          <svg
            aria-hidden="true"
            className="uncover"
            height="48"
            overflow="visible"
            preserveAspectRatio="none"
            viewBox="0 0 120 48"
            width="100%"
          >
            <defs>
              <linearGradient id={`gradient-${label}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopOpacity="0.28" style={{ stopColor: color }} />
                <stop offset="100%" stopOpacity="0" style={{ stopColor: color }} />
              </linearGradient>
            </defs>
            <path
              d={`${buildSparkline(sparkline)} L 120 48 L 0 48 Z`}
              fill={`url(#gradient-${label})`}
            />
            <path
              d={buildSparkline(sparkline)}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.25"
              style={{ stroke: color }}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </Box>

        <Group justify="space-between" wrap="nowrap">
          <Text c="dimmed" size="sm">
            Holdings
          </Text>
          <Text fw={600}>{holdings}</Text>
        </Group>
      </Stack>
    </Paper>
  );
}
