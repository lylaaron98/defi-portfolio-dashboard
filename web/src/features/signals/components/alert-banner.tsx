"use client";

import { ROUTES } from "@/lib/constants/routes";
import { ActionIcon, Text } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import Link from "next/link";
import classes from "./signals.module.css";
import { useSignals } from "./signals-provider";
import { ICONS } from "./state-tag";

/** Says when a monitor alerts, on whichever page is open, until it's opened or closed. */
export function AlertBanner() {
  const signals = useSignals();
  if (!signals) return null;
  const { notices, dismiss } = signals;
  const [newest, ...others] = notices;
  const Icon = newest && ICONS[newest.said];
  return (
    <div className={classes.banners} role="alert">
      {newest ? (
        <div className={classes.banner} data-show={newest.said} key={`${newest.id} ${newest.at}`}>
          <Icon aria-hidden size={24} />
          <Link href={ROUTES.SIGNALS} onClick={dismiss}>
            <Text fw={700} lh={1.35} size="sm">
              {newest.said === "warning" ? `Close: ${newest.text}` : newest.text}
            </Text>
            <Text c="dimmed" size="xs">
              {others.length
                ? `And ${others.length} more. Open Signals to see them`
                : "Open Signals to see it"}
            </Text>
          </Link>
          <ActionIcon
            aria-label="Close this alert"
            color="gray"
            onClick={dismiss}
            radius="xl"
            size={44}
            variant="subtle"
          >
            <IconX aria-hidden size={18} />
          </ActionIcon>
        </div>
      ) : null}
    </div>
  );
}
