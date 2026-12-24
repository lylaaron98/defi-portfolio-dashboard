import { Badge, Group, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";

interface PageHeadProps {
  title: string;
  /** Where the figures came from, or null when they're made up. */
  source: string | null;
  children: ReactNode;
}

/** The name of a page, what it's for, and a mark when its figures are made up. */
export function PageHead({ title, source, children }: PageHeadProps) {
  return (
    <Stack className="arrive" gap={4}>
      <Group gap="sm">
        <Title order={1}>{title}</Title>
        {source === null ? (
          <Badge radius="xl" size="lg" variant="light">
            Sample data
          </Badge>
        ) : null}
      </Group>
      <Text c="dimmed" maw={680} size="sm" style={{ textWrap: "pretty" }}>
        {children} {source === null ? "Every figure here is made up." : `Figures from ${source}.`}
      </Text>
    </Stack>
  );
}
