"use client";

import { Modal, SegmentedControl, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useState } from "react";
import type { Kind } from "../lib/fields";
import { ownBook, useBook } from "../lib/figures";
import type { Asked } from "./add-figures";
import { AskAi } from "./ask-ai";
import { EntryForm } from "./entry-form";
import { UploadFile } from "./upload-file";

const WAYS = [
  { value: "type", label: "Type it in" },
  { value: "file", label: "Upload a file" },
  { value: "ai", label: "Use AI" },
];

export const ONE: Record<Kind, string> = {
  holdings: "holding",
  simulations: "simulation",
  trades: "trade",
};

interface FiguresDialogProps {
  asked: Asked;
  kinds: Kind[];
  open: boolean;
  onClose: () => void;
}

export function FiguresDialog({ asked, kinds, open, onClose }: FiguresDialogProps) {
  const phone = useMediaQuery("(max-width: 40rem)");
  const [way, setWay] = useState("type");
  const [kind, setKind] = useState(asked.kind);
  const demo = useBook() !== ownBook;
  const changing = asked.id !== undefined;

  return (
    <Modal
      fullScreen={phone}
      onClose={onClose}
      opened={open}
      overlayProps={{ backgroundOpacity: 0.55 }}
      radius={phone ? 0 : "28px"}
      size="lg"
      styles={{
        content: { background: "var(--app-raised)" },
        header: { background: "var(--app-raised)" },
        title: { fontSize: "1.25rem", fontWeight: 700 },
      }}
      title={
        changing
          ? `Change this ${ONE[asked.kind]}`
          : demo
            ? "Add to the demo"
            : "Add your own figures"
      }
      closeButtonProps={{ "aria-label": "Close" }}
    >
      <Stack gap="lg">
        {changing ? null : (
          <SegmentedControl
            aria-label="How to add them"
            data={WAYS}
            fullWidth
            onChange={setWay}
            radius="xl"
            value={way}
          />
        )}
        {way !== "file" && !changing && kinds.length > 1 ? (
          <SegmentedControl
            aria-label="What to add"
            data={kinds.map((each) => ({ value: each, label: `A ${ONE[each]}` }))}
            onChange={setKind}
            radius="xl"
            value={kind}
          />
        ) : null}
        {way === "type" ? (
          <EntryForm asked={{ ...asked, kind }} key={kind} onDone={onClose} />
        ) : way === "file" ? (
          <UploadFile kinds={kinds} onDone={onClose} />
        ) : (
          <AskAi key={kind} kind={kind} onDone={onClose} />
        )}
        <Text c="dimmed" size="xs">
          {demo
            ? "Only the demo changes. It’s saved in this browser on this device, and a reset clears it."
            : "Saved in this browser on this device only. Settings has a backup you can move to another device."}
        </Text>
      </Stack>
    </Modal>
  );
}
