"use client";

import { ROUTES } from "@/lib/constants/routes";
import { Alert, Anchor } from "@mantine/core";
import Link from "next/link";
import { ownBook, useBook } from "../lib/figures";

/** Shown in place of a page's figures. Samples never stand in for ones that can't be read. */
export function Unreadable() {
  if (useBook() !== ownBook) {
    return (
      <Alert color="red" radius="lg" title="The demo’s figures can’t be read" variant="light">
        Reset the demo to start again. Your real figures aren’t affected.
      </Alert>
    );
  }
  return (
    <Alert color="red" radius="lg" title="Your saved figures can’t be read" variant="light">
      Nothing has been removed. In{" "}
      <Anchor component={Link} href={ROUTES.SETTINGS} underline="always">
        Settings
      </Anchor>{" "}
      you can download them, bring back a backup, or remove them and start again.
    </Alert>
  );
}
