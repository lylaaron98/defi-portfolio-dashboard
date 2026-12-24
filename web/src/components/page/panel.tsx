import { Group, Paper, Stack, Text, Title } from "@mantine/core";
import { type CSSProperties, type ReactNode, useId } from "react";

interface PanelProps {
  title: string;
  note?: ReactNode;
  /** Controls that sit across from the title. */
  tools?: ReactNode;
  order?: number;
  children: ReactNode;
}

export function Panel({ title, note, tools, order = 1, children }: PanelProps) {
  const id = useId();
  return (
    <Paper
      aria-labelledby={id}
      className="glass-panel arrive"
      component="section"
      miw={0}
      p={{ base: "md", sm: "xl" }}
      radius="28px"
      style={{ "--order": order } as CSSProperties}
    >
      <Stack gap="lg">
        <Group align="flex-start" gap="md" justify="space-between">
          <div>
            <Title id={id} order={2} size="h3">
              {title}
            </Title>
            {note ? (
              <Text c="dimmed" maw={640} mt={4} size="sm" style={{ textWrap: "pretty" }}>
                {note}
              </Text>
            ) : null}
          </div>
          {tools}
        </Group>
        {children}
      </Stack>
    </Paper>
  );
}
