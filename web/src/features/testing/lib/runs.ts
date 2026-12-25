import { minuteEnd } from "@/features/replay/lib/levels";
import { fullDay } from "@/lib/format";
import type { Gap, TestRun, Trade } from "./types";

export const GAPS: { value: Gap; label: string }[] = [
  { value: "narrow", label: "Narrow gap" },
  { value: "wide", label: "Wide gap" },
];

/** Minutes after 09:30 as a New York time. */
const clock = (minutes: number) => minuteEnd(minutes - 1);

export function when({ day, boughtAt, soldAt }: Trade) {
  if (boughtAt !== null && soldAt !== null && soldAt >= boughtAt) {
    return `${fullDay(day)}, ${clock(boughtAt)} to ${clock(soldAt)}`;
  }
  // A short trade is sold first, and a time can be left out
  const bought = boughtAt === null ? "" : `, bought ${clock(boughtAt)}`;
  const sold = soldAt === null ? "" : `, sold ${clock(soldAt)}`;
  return fullDay(day) + bought + sold;
}

export const summary = (run: TestRun) => {
  if (run.own) return run.own.market || "Added by you";
  return `Version ${run.version}, ${run.symbol} ${run.kind}`;
};

/** To pick one from a list. Two runs can share a rule's name, so it says which is which. */
export const runChoice = (run: TestRun) => ({
  value: run.id,
  label: `${run.rule}, ${summary(run)}`,
});

/** Whether a higher number for one of these says anything about the other. */
export const testedAlike = (one: TestRun, other: TestRun) =>
  !one.own &&
  !other.own &&
  one.symbol === other.symbol &&
  one.kind === other.kind &&
  one.from === other.from &&
  one.to === other.to;
