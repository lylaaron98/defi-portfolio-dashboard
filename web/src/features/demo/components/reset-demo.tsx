"use client";

import { NOT_SAVED } from "@/features/own-figures/components/entry-form";
import { Button, Group, Text } from "@mantine/core";
import { IconRestore } from "@tabler/icons-react";
import { useState } from "react";
import { resetDemo, useDemoChanged } from "../lib/demo-books";

/** Asks once more before it clears anything. With nothing to undo it can't be pressed. */
export function ResetDemo() {
  const changed = useDemoChanged();
  const [sure, setSure] = useState(false);
  const [said, setSaid] = useState("");
  const asking = sure && changed;

  return (
    <Group gap="xs">
      <Button
        color={asking ? "red" : undefined}
        disabled={!changed}
        leftSection={<IconRestore aria-hidden size={16} />}
        onClick={() => {
          setSaid("");
          if (!sure) return setSure(true);
          setSure(false);
          setSaid(resetDemo() ? "The demo is back to its start." : NOT_SAVED);
        }}
        radius="xl"
        variant="light"
      >
        {asking ? "Yes, reset the demo" : "Reset demo"}
      </Button>
      {asking ? (
        <Button onClick={() => setSure(false)} radius="xl" variant="subtle">
          Cancel
        </Button>
      ) : null}
      <Text c="dimmed" role="status" size="sm">
        {asking ? "This clears every change you made in the demo." : said}
      </Text>
    </Group>
  );
}
