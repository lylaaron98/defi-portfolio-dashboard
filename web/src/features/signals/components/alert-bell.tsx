"use client";

import { ROUTES } from "@/lib/constants/routes";
import { IconBell } from "@tabler/icons-react";
import Link from "next/link";
import classes from "./signals.module.css";
import { useSignals } from "./signals-provider";

/** How many monitors are over their limit now. */
export function AlertBell() {
  const rows = useSignals()?.board?.rows ?? [];
  const count = rows.filter(({ state }) => state.show === "alert").length;
  return (
    <Link
      aria-label={count ? `Signals, ${count} ${count === 1 ? "alert" : "alerts"} now` : "Signals"}
      className={classes.bell}
      href={ROUTES.SIGNALS}
    >
      <IconBell aria-hidden size={20} stroke={1.5} />
      {count ? <span className={classes.count}>{count}</span> : null}
    </Link>
  );
}
