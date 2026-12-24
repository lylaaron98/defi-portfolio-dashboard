import { Stack, Text, Title } from "@mantine/core";

/** A page that isn't built yet: what it will show, and what has to come first. */
export function ComingLater({
  title,
  will,
  first,
}: {
  title: string;
  will: string;
  first?: string;
}) {
  return (
    <Stack className="arrive" gap="md" maw={620}>
      <Title order={1}>{title}</Title>
      <Text>{will}</Text>
      <Text c="dimmed" size="sm">
        Not built yet.{first ? ` ${first}` : ""}
      </Text>
    </Stack>
  );
}
