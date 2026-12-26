/** Reads the two feed formats and the timetable the publishers use, with nothing but their text. */
import { z } from "zod";

export interface Entry {
  id: string;
  title: string;
  summary: string;
  link: string;
  /** In milliseconds since 1970, as the publisher stamped it. */
  at: number;
}

export interface Due {
  title: string;
  /** New York day and time, such as 2028-01-07 and 08:30. */
  day: string;
  time: string;
}

const LONGEST = 600;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const entrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  // A link of any other kind could run code when it's clicked
  link: z.url({ protocol: /^https$/ }),
  at: z.number(),
});

const unescaped = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, ten, sixteen, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? (name === "nbsp" ? " " : whole);
    const code = ten ? Number(ten) : parseInt(sixteen, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** What's written in a field, whichever way it was wrapped. */
function field(block: string, name: string): string {
  const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block)?.[1] ?? "";
  const kept = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(found)?.[1];
  return (kept ?? unescaped(found)).trim();
}

/** One line of plain text. Some publishers wrap their punctuation twice, so it's undone once more. */
function tidy(text: string): string {
  const plain = unescaped(text)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\s\p{C}]+/gu, " ")
    .trim();
  return plain.length <= LONGEST ? plain : `${plain.slice(0, LONGEST - 1).trimEnd()}…`;
}

/**
 * The entries of an RSS or Atom feed. Throws when it isn't one, or an entry can't be read. `skipBad` leaves
 * that entry out instead, and only throws when none can be read.
 */
export function readFeed(text: string, skipBad = false): Entry[] {
  const atom = /<feed[\s>]/.test(text);
  if (!atom && !/<rss[\s>]/.test(text)) throw new Error("A page came instead of a feed.");
  const blocks = text.match(atom ? /<entry[\s>][\s\S]*?<\/entry>/g : /<item[\s>][\s\S]*?<\/item>/g);
  const entries = (blocks ?? []).map((block) => {
    const link = atom
      ? unescaped(/<link\s[^>]*?href="([^"]*)"/.exec(block)?.[1] ?? "")
      : field(block, "link");
    const title = tidy(field(block, "title"));
    const summary = tidy(
      atom ? field(block, "content") || field(block, "summary") : field(block, "description"),
    );
    return entrySchema.safeParse({
      id: field(block, atom ? "id" : "guid") || link,
      title,
      summary: summary === title ? "" : summary,
      link,
      at: Date.parse(field(block, atom ? "published" : "pubDate")),
    });
  });
  const good = entries.flatMap(({ data }) => (data ? [data] : []));
  if (skipBad ? !good.length : good.length < entries.length) {
    throw new Error("An entry can’t be read.");
  }
  return good;
}

/** Everything in a calendar file that has a day and time. */
export function readTimetable(text: string): Due[] {
  if (!text.startsWith("BEGIN:VCALENDAR")) throw new Error("A page came instead of a timetable.");
  // A long line carries on after a line break and a space
  const lines = text.replace(/\r?\n[ \t]/g, "");
  return (lines.match(/^BEGIN:VEVENT[\s\S]*?^END:VEVENT/gm) ?? []).flatMap((event) => {
    const title = /^SUMMARY[^:\n]*:(.*)$/m.exec(event)?.[1]?.trim();
    const at = /^DTSTART[^:\n]*:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/m.exec(event);
    return title && at
      ? [{ title, day: `${at[1]}-${at[2]}-${at[3]}`, time: `${at[4]}:${at[5]}` }]
      : [];
  });
}
