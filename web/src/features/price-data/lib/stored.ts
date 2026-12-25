/** What the engine says is stored, missing or odd. It never sends a price. */
import { z } from "zod";

const day = z.iso.date();
const count = z.number().int().min(0);

const finding = z.object({
  /** The `id` of what it's about. */
  instrument: z.string(),
  name: z.string(),
  day,
  /** New York time, or UTC for crypto. From the first of them to the end of the last. */
  from: z.string(),
  to: z.string(),
  minutes: count,
  /** How many separate stretches the minutes are in. */
  times: count,
  what: z.string(),
  reason: z.string(),
  /** Whether a test leaves the day out because of it. */
  skip: z.boolean(),
});

export const storedSchema = z.object({
  coverage: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.string(),
      source: z.string(),
      zone: z.enum(["New York", "UTC"]),
      /** For options, how many. */
      contracts: count,
      /** Null when nothing is stored yet. */
      first: day.nullable(),
      last: day.nullable(),
      prices: count,
      months: z.array(z.object({ month: z.string().regex(/^\d{4}-\d\d$/), prices: count })),
      /** The latest ones, oldest first. Empty for options, which are only counted. */
      days: z.array(
        z.object({
          day,
          state: z.enum(["complete", "quiet", "skipped"]),
          stored: count,
          expected: count,
          notes: z.array(z.string()),
        }),
      ),
    }),
  ),
  gaps: z.array(finding),
  odd: z.array(finding),
});

export type PriceDataReport = z.infer<typeof storedSchema> & { problem?: string };
export type Coverage = PriceDataReport["coverage"][number];
export type StoredDay = Coverage["days"][number];
export type DayState = StoredDay["state"];
export type Finding = z.infer<typeof finding>;

export const NOTHING: PriceDataReport = { coverage: [], gaps: [], odd: [] };

/** Newest first. */
export const newestFirst = (found: Finding[]) =>
  [...found].sort((a, b) => b.day.localeCompare(a.day) || b.from.localeCompare(a.from));

/** Every month from the first to the last, so that one with nothing stored shows as empty. */
export function everyMonth(months: Coverage["months"]): Coverage["months"] {
  if (!months.length) return [];
  const held = new Map(months.map(({ month, prices }) => [month, prices]));
  const last = months[months.length - 1].month;
  const all: Coverage["months"] = [];
  let [year, number] = months[0].month.split("-").map(Number);
  for (;;) {
    const month = `${year}-${String(number).padStart(2, "0")}`;
    all.push({ month, prices: held.get(month) ?? 0 });
    if (month >= last) return all;
    [year, number] = number === 12 ? [year + 1, 1] : [year, number + 1];
  }
}
