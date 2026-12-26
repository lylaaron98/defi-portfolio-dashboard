import {
  IconAlertCircle,
  IconAlertTriangle,
  IconBan,
  IconBellOff,
  IconCheck,
  IconClock,
  IconPower,
} from "@tabler/icons-react";
import { NAMES } from "../lib/show";
import classes from "./signals.module.css";

export const ICONS = {
  ok: IconCheck,
  back: IconCheck,
  warning: IconAlertTriangle,
  alert: IconAlertCircle,
  past: IconClock,
  waiting: IconClock,
  blocked: IconBan,
  muted: IconBellOff,
  off: IconPower,
};

/** A state as a word with its own shape, so colour isn't the only thing that tells them apart. */
export function StateTag({ show }: { show: keyof typeof NAMES }) {
  const Icon = ICONS[show];
  return (
    <span className={classes.state} data-show={show}>
      <Icon aria-hidden size={18} stroke={2} />
      {NAMES[show]}
    </span>
  );
}
