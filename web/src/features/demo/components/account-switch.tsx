"use client";

import { SegmentedControl } from "@mantine/core";
import type { AccountInUse } from "../lib/account";
import classes from "./account-switch.module.css";
import { useKeepAccount, useSwitchAccount } from "../lib/use-account";

const NAMES: { value: AccountInUse; label: string }[] = [
  { value: "demo", label: "Demo" },
  { value: "real", label: "Real" },
];

/** In the top bar of every page, so it's always clear whose money is on show. */
export function AccountSwitch({
  account,
  className,
}: {
  account: AccountInUse;
  className?: string;
}) {
  const { opening, open } = useSwitchAccount();
  useKeepAccount(account);
  return (
    <SegmentedControl
      aria-label="Account in use"
      className={className}
      classNames={classes}
      data={NAMES}
      onChange={open}
      radius="xl"
      value={opening ?? account}
    />
  );
}
