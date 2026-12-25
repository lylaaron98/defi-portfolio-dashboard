"use client";

import { Panel } from "@/components/page/panel";
import { Button, Text } from "@mantine/core";
import type { ReactNode } from "react";
import { useSwitchAccount } from "../lib/use-account";

/** Takes the place of figures the real account doesn't have. Samples never do. */
export function NothingYet({ title, children }: { title: string; children: ReactNode }) {
  const { opening, open } = useSwitchAccount();
  return (
    <Panel title={title}>
      <Text maw={620} size="sm">
        {children}
      </Text>
      <Button
        loading={opening !== null}
        onClick={() => open("demo")}
        radius="xl"
        style={{ alignSelf: "flex-start" }}
        variant="light"
      >
        See it in the demo
      </Button>
    </Panel>
  );
}
