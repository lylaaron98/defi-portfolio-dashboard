/* Reads when companies report, for the calendar on News. See https://open.moomoo.com/api/overview */
import { symbolSchema } from "@/features/prices/lib/chart-data";
import { inNewYork } from "@/features/news/lib/new-york";
import type { CalendarEvent } from "@/features/news/lib/types";
import { z } from "zod";
import { type MoomooClient, readable } from "./moomoo-client";

const DAY = 86_400_000;
/** moomoo answers for this many days at a time. */
const STRETCH = 7;
/** The largest companies of each day. In a busy week hundreds report. */
const EACH_DAY = 20;
const FURTHEST = 100 * DAY;

const WHEN: Record<string, string> = {
  BEFORE: "before the US market opens",
  AFTER: "after the US market closes",
};

const listSchema = z.object({
  data: z.object({
    items: z.array(
      // One entry in a form that isn't known mustn't hide the rest
      z
        .object({
          code: z.string().startsWith("US."),
          name: z.string().nullish(),
          earnings_date: z.iso.date(),
          pub_type: z.string().nullish(),
          period_text: z.string().nullish(),
        })
        .nullable()
        .catch(null),
    ),
  }),
});

/** What's left of a month such as 2027-01, or null when it's over or too far away. */
export async function earnings(client: MoomooClient, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const now = Date.now();
  const today = inNewYork(now).day;
  const [year, number] = month.split("-").map(Number);
  const start = Math.max(Date.parse(`${month}-01`), Date.parse(today));
  const end = Date.UTC(year, number, 0);
  if (start > end || start > now + FURTHEST) return null;

  const stretches: Promise<CalendarEvent[]>[] = [];
  for (let from = start; from <= end; from += STRETCH * DAY) {
    stretches.push(between(client, from, Math.min(from + (STRETCH - 1) * DAY, end)));
  }
  return (await Promise.all(stretches)).flat();
}

const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

async function between(client: MoomooClient, from: number, to: number): Promise<CalendarEvent[]> {
  const asked = new URLSearchParams({
    market: "US",
    begin_date: dayOf(from),
    end_date: dayOf(to),
    sort_type: "MARKET_CAP",
    count: String(EACH_DAY),
  });
  const content = await client.ask(`/api/v1.0/quote/earnings-calendar?${asked}`, {
    denied: "moomoo didn’t let this site read earnings dates with the permission you gave.",
  });
  const found = new Map<string, CalendarEvent>();
  for (const each of readable(listSchema, content).data.items) {
    const symbol = symbolSchema.safeParse(each?.code.slice(3)).data;
    if (!each || !symbol) continue;
    const day = each.earnings_date;
    // The rest of the page is in English, and the symbol already says which company it is
    const name = /\p{Script=Han}/u.test(each.name ?? "") ? null : each.name;
    const quarter = /^(\d{4})Q([1-4])$/.exec(each.period_text ?? "");
    found.set(`${symbol}-${day}`, {
      id: `earnings-${symbol}-${day}`,
      title: `${symbol} earnings`,
      about: [name, quarter && `Q${quarter[2]} ${quarter[1]}`].filter(Boolean).join(", "),
      topic: "Earnings",
      day,
      time: null,
      when: WHEN[each.pub_type ?? ""],
    });
  }
  // The largest stay first within each day
  return [...found.values()].sort((a, b) => a.day.localeCompare(b.day));
}
