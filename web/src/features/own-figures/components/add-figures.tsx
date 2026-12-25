"use client";

import { Button } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { Kind, Texts } from "../lib/fields";

// Only fetched once it's opened, so the pages stay as light as before
const load = () => import("./figures-dialog").then((all) => all.FiguresDialog);
const FiguresDialog = dynamic(load, { ssr: false });

/** Something to change, or something new when it has no id. */
export interface Asked {
  kind: Kind;
  id?: string;
  texts?: Texts;
}

/** The window for adding or changing figures, and what opens it. */
export function useFiguresDialog(kinds: Kind[]) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [open, setOpen] = useState(false);
  const [times, setTimes] = useState(0);
  return {
    ask: (next: Asked) => {
      setAsked(next);
      // A new number starts the form afresh
      setTimes(times + 1);
      setOpen(true);
    },
    dialog: asked ? (
      <FiguresDialog
        asked={asked}
        key={times}
        kinds={kinds}
        onClose={() => setOpen(false)}
        open={open}
      />
    ) : null,
  };
}

export function AddButton({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <Button
      leftSection={<IconPlus aria-hidden size={16} />}
      onClick={onClick}
      onPointerEnter={() => void load()}
      radius="xl"
    >
      {children}
    </Button>
  );
}
