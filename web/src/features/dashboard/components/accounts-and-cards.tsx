"use client";

import { CARDS } from "@/features/dashboard/lib/sample-wallet";
import { Badge, Button, Group, Paper, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconPlus, IconTrendingUp } from "@tabler/icons-react";
import { type CSSProperties, useState } from "react";

export function AccountsAndCards() {
  const [pressed, setPressed] = useState(false);

  return (
    <Paper
      className="glass-panel arrive"
      component="section"
      p={{ base: "lg", sm: "xl" }}
      radius="28px"
      style={
        {
          "--order": 2,
          background: "linear-gradient(180deg, rgba(17,18,20,0.98), rgba(17,18,20,0.84))",
          border: "1px solid rgba(255,255,255,0.06)",
        } as CSSProperties
      }
    >
      <Stack gap="lg">
        <Group justify="space-between">
          <div>
            <Text component="h2" fw={700} size="lg">
              Accounts and Cards
            </Text>
            <Text c="dimmed" size="sm">
              Operational spending split across treasury, marketing, and reserve lines.
            </Text>
          </div>
          <Badge
            color="teal"
            leftSection={<IconTrendingUp size={14} />}
            radius="xl"
            size="lg"
            variant="light"
          >
            Sample cashflow
          </Badge>
        </Group>

        <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }} spacing="lg">
          {CARDS.map((card) => (
            <Paper
              className="gloss-card card-hover-lift"
              key={card.digits}
              p="lg"
              radius="xl"
              style={{
                background: card.gradient,
                color: "#101114",
                minHeight: 152,
              }}
            >
              <Stack h="100%" justify="space-between">
                <Group justify="space-between" wrap="nowrap">
                  <Text fw={800}>{card.label}</Text>
                  <Text aria-hidden fw={700} size="sm">
                    ●●●
                  </Text>
                </Group>
                <Stack gap={4}>
                  <Text fw={600} size="sm">
                    {card.holder}
                  </Text>
                  <Text fw={800}>Debit •••• {card.digits}</Text>
                </Stack>
              </Stack>
            </Paper>
          ))}
        </SimpleGrid>

        <Stack gap="xs">
          <Button
            leftSection={<IconPlus size={16} />}
            onClick={() => setPressed(true)}
            radius="xl"
            size="md"
            variant="outline"
          >
            Add Payment Method
          </Button>
          <Text c={pressed ? "orange.4" : "dimmed"} role="status" size="xs" ta="center">
            {pressed
              ? "Nothing was added. This part isn’t built yet."
              : "Sample cards. Adding one isn’t built yet."}
          </Text>
        </Stack>
      </Stack>
    </Paper>
  );
}
