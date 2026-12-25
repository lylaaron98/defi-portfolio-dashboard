"use client";

import { Panel } from "@/components/page/panel";
import { Alert, Button, FileButton, Group, Text } from "@mantine/core";
import { IconDownload, IconUpload } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { download, textOf } from "../lib/files";
import { backupOf, type Figures, figuresFrom, ownBook, today } from "../lib/figures";
import { NOT_SAVED } from "./entry-form";

const count = ({ holdings, simulations, trades }: Figures) =>
  `Holdings: ${holdings.length}. Simulations: ${simulations.length}. Simulated trades: ${trades.length}.`;

/** Saves what's here to a file, brings it back, or clears it. */
export function BackupPanel({ order = 1 }: { order?: number }) {
  const figures = ownBook.use();
  const [found, setFound] = useState<Figures | null>(null);
  const [sure, setSure] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const again = useRef<() => void>(null);

  const some =
    !figures || figures.holdings.length + figures.simulations.length + figures.trades.length > 0;

  const open = async (file: File | null) => {
    if (!file) return;
    const content = await textOf(file);
    const read = "text" in content ? figuresFrom(content.text) : null;
    setFound(read);
    setSure(false);
    setSaid(
      read ? null : { text: "This isn’t a backup from this app, or it’s damaged.", bad: true },
    );
    again.current?.();
  };
  const bringBack = (backup: Figures) => {
    const done = ownBook.restore(backup);
    setFound(null);
    setSaid(done ? { text: "Your backup is back." } : { text: NOT_SAVED, bad: true });
  };

  return (
    <Panel
      note="Kept in this browser on this device, and never sent to the site. Anyone who uses this browser can see them, whoever is signed in. Your phone and computer each have their own. Clearing your browser’s data removes them, and Safari can after a week without a visit, so keep a backup."
      order={order}
      title="Your own figures"
    >
      {figures ? (
        <Text size="sm">{count(figures)}</Text>
      ) : (
        <Text c="var(--app-loss)" size="sm">
          What’s saved here can’t be read. Download it before you remove it.
        </Text>
      )}
      <Group gap="xs">
        <Button
          disabled={!some}
          leftSection={<IconDownload aria-hidden size={16} />}
          onClick={() =>
            download(
              `my-figures-${today()}.json`,
              figures ? backupOf(figures) : (ownBook.savedText() ?? ""),
              "application/json",
            )
          }
          radius="xl"
          variant="light"
        >
          Download a backup
        </Button>
        <FileButton accept=".json,application/json" onChange={open} resetRef={again}>
          {(button) => (
            <Button
              {...button}
              leftSection={<IconUpload aria-hidden size={16} />}
              radius="xl"
              variant="light"
            >
              Bring back a backup
            </Button>
          )}
        </FileButton>
        {some ? (
          <Button
            color="red"
            onClick={() => {
              if (!sure) return setSure(true);
              setSure(false);
              setSaid(
                ownBook.removeAll()
                  ? { text: "Everything is removed." }
                  : { text: NOT_SAVED, bad: true },
              );
            }}
            radius="xl"
            variant="light"
          >
            {sure ? "Yes, remove everything" : "Remove everything"}
          </Button>
        ) : null}
      </Group>
      {found ? (
        <Alert radius="lg" title="This backup has" variant="light">
          <Text mb="sm" size="sm">
            {count(found)} {some ? "It replaces everything saved here now." : null}
          </Text>
          <Group gap="xs">
            <Button onClick={() => bringBack(found)} radius="xl" size="xs">
              {some ? "Replace mine with it" : "Bring it back"}
            </Button>
            <Button onClick={() => setFound(null)} radius="xl" size="xs" variant="default">
              Cancel
            </Button>
          </Group>
        </Alert>
      ) : null}
      <Text c={said?.bad ? "var(--app-loss)" : undefined} role="status" size="sm">
        {said?.text}
      </Text>
    </Panel>
  );
}
