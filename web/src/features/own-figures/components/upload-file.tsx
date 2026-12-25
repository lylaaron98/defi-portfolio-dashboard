"use client";

import { Alert, Button, FileButton, Group, Stack, Text } from "@mantine/core";
import { IconDownload, IconUpload } from "@tabler/icons-react";
import { useRef, useState } from "react";
import type { Kind } from "../lib/fields";
import { download, type ReadFile, readTemplate, templateOf, textOf } from "../lib/files";
import { Review } from "./review";

export function UploadFile({ kinds, onDone }: { kinds: Kind[]; onDone: () => void }) {
  const [chosen, setChosen] = useState<{ name: string; answer: ReadFile } | null>(null);
  const again = useRef<() => void>(null);

  const open = async (file: File | null) => {
    if (!file) return;
    const content = await textOf(file);
    setChosen({
      name: file.name,
      answer: "problem" in content ? content : readTemplate(content.text),
    });
    // So that the same file can be picked again once it's fixed
    again.current?.();
  };

  const answer = chosen?.answer;
  return (
    <Stack gap="lg">
      <div>
        <Text fw={600}>1. Fill in a template</Text>
        <Text c="dimmed" mb="xs" size="sm">
          It opens in Excel, Numbers or Google Sheets. Keep the first line, and save it as CSV.
        </Text>
        <Group gap="xs">
          {kinds.map((kind) => (
            <Button
              key={kind}
              leftSection={<IconDownload aria-hidden size={16} />}
              onClick={() => download(`${kind}-template.csv`, templateOf(kind), "text/csv")}
              radius="xl"
              variant="light"
            >
              {kind[0].toUpperCase() + kind.slice(1)} template
            </Button>
          ))}
        </Group>
      </div>
      <div>
        <Text fw={600}>2. Upload it</Text>
        <Text c="dimmed" mb="xs" size="sm">
          It’s read on this device and isn’t sent anywhere. You see it before anything is saved.
        </Text>
        <FileButton accept=".csv,.txt,.tsv,text/csv" onChange={open} resetRef={again}>
          {(button) => (
            <Button {...button} leftSection={<IconUpload aria-hidden size={16} />} radius="xl">
              Choose a file
            </Button>
          )}
        </FileButton>
      </div>
      {chosen && answer ? (
        <Stack aria-live="polite" gap="sm">
          <Text fw={600} style={{ overflowWrap: "anywhere" }}>
            {chosen.name}
          </Text>
          {answer.problem !== undefined ? (
            <Alert color="yellow" radius="lg" variant="light">
              {answer.problem}
            </Alert>
          ) : answer.rows.length ? (
            // A new file starts the review afresh
            <Review
              key={JSON.stringify([chosen.name, answer.rows.length, answer.rows[0]])}
              kind={answer.kind}
              lines={answer.rows}
              onDone={onDone}
            />
          ) : (
            <Alert color="yellow" radius="lg" variant="light">
              {answer.examples
                ? "This only has the example lines. Add your own under them."
                : "This has no lines under its headings yet."}
            </Alert>
          )}
        </Stack>
      ) : null}
    </Stack>
  );
}
