/** How far to trust a result. The engine works it out, in `trust.py`, and this puts it into words. */
import { amount, dollars } from "@/lib/format";
import { z } from "zod";
import { ENOUGH_TRADES } from "./results";

const ENOUGH_DAYS = 30;

export const trustSchema = z.object({
  verdict: z.enum(["too little", "lost", "not enough", "practice", "held up"]),
  days: z.number(),
  /** Every different version or setting tested on any of the same dates, by any rule. */
  tries: z.number(),
  byRule: z.number(),
  /** The tries once those that did nearly the same are counted together. */
  separate: z.number(),
  /** The profit it takes to stand out from luck, for each gap. Null if there's too little to say. */
  bars: z.array(z.object({ luck: z.number(), alone: z.number(), needed: z.number() }).nullable()),
});

export type Trust = z.infer<typeof trustSchema>;
export type Verdict = Trust["verdict"];

export const VERDICTS: Record<Verdict, { name: string; why: string }> = {
  "too little": {
    name: "Too little to judge",
    why: `It takes ${ENOUGH_TRADES} finished trades, ${ENOUGH_DAYS} days and a known profit to say anything.`,
  },
  lost: {
    name: "Didn’t make money",
    why: "It made nothing after costs, so there’s no profit to explain.",
  },
  "not enough": {
    name: "Not enough evidence",
    why: "Luck could explain this result.",
  },
  practice: {
    name: "Passed practice only",
    why: "It made more than luck explains. But rules get changed to fit these dates, so the final check is the real test.",
  },
  "held up": {
    name: "Held up so far",
    why: "It made more than luck explains, on dates kept apart for a final check. That isn’t a promise about later.",
  },
};

export const triesCount = (count: number) => `${amount(count)} ${count === 1 ? "try" : "tries"}`;

/** What was counted, and why it may count for less than it looks. */
export function counted({ tries, byRule, separate }: Trust): string {
  if (tries === 1) return "This is the only version tried on these dates.";
  const others = tries - byRule;
  const whose = others
    ? `${amount(byRule)} by this rule and ${amount(others)} by others`
    : "all by this rule";
  const about = Math.max(1, Math.round(separate));
  const alike =
    about < tries
      ? ` Some did much the same, so together they count as about ${amount(about)}.`
      : "";
  return `There were ${triesCount(tries)} on these dates, ${whose}.${alike}`;
}

export const barNote = ({ tries }: Trust) =>
  tries === 1 ? "To stand out from luck" : `To stand out from luck, after ${triesCount(tries)}`;

export const aboutDollars = (value: number) => dollars(Math.round(value)).replace(/\.00$/, "");
