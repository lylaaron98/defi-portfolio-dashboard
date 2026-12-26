/** Turns the engine's answer into what the News page shows. */
import { shortDay, weekday } from "@/lib/format";
import { z } from "zod";
import { inNewYork } from "./new-york";
import { DUE_TOPICS, type News, TOPICS } from "./types";

const moment = z.iso.datetime({ offset: true });

export const newsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      source: z.string(),
      topic: z.enum(TOPICS),
      title: z.string(),
      summary: z.string(),
      // A link of any other kind could run code when it's clicked
      link: z.url({ protocol: /^https$/ }),
      publishedAt: moment,
      seenAt: moment,
      steady: z.boolean(),
    }),
  ),
  headlines: z.array(
    z.object({
      id: z.string(),
      publisher: z.string(),
      official: z.boolean(),
      title: z.string(),
      link: z.url({ protocol: /^https$/ }),
      publishedAt: moment,
      seenAt: moment,
      steady: z.boolean(),
    }),
  ),
  speeds: z.array(
    z.object({
      source: z.string(),
      items: z.number(),
      medianSeconds: z.number(),
      slowestSeconds: z.number(),
    }),
  ),
  groups: z.object({
    state: z.enum(["off", "starting", "on", "problem"]),
    problem: z.string().nullable(),
    names: z.array(z.string()),
    lost: z.array(z.string()),
    messages: z.array(
      z.object({
        id: z.string(),
        group: z.string(),
        writer: z.string(),
        text: z.string(),
        // Anyone in a group can write a link, so one that can't be used only leaves itself out
        link: z
          .url({ protocol: /^https$/ })
          .nullable()
          .catch(null),
        page: z
          .url({ protocol: /^https$/ })
          .nullable()
          .catch(null),
        pageTitle: z.string(),
        sentAt: moment,
        seenAt: moment.nullable(),
      }),
    ),
  }),
  running: z.boolean(),
  sources: z.array(
    z.object({
      name: z.string(),
      publisher: z.string(),
      checkedAt: moment.nullable(),
      problem: z.string().nullable(),
    }),
  ),
  alerts: z.string(),
  events: z.array(
    z.object({ id: z.string(), title: z.string(), topic: z.enum(DUE_TOPICS), at: moment }),
  ),
});

export function howLong(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole < 1) return "at once";
  if (whole < 120) return `${whole} second${whole === 1 ? "" : "s"}`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

/** Such as "4 min ago", or the day once it's a day old. */
export function howLongAgo(gone: number, day: string): string {
  const minutes = Math.floor(gone / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  return minutes < 24 * 60 ? `${Math.floor(minutes / 60)} h ago` : weekday(day);
}

type Stored = Pick<
  z.infer<typeof newsSchema>["items"][number],
  "publishedAt" | "seenAt" | "steady"
>;

function times({ publishedAt, seenAt, steady }: Stored) {
  const [out, seen] = [inNewYork(publishedAt), inNewYork(seenAt)];
  const at = Date.parse(publishedAt);
  return {
    at,
    day: out.day,
    published: out.time,
    seen: seen.day === out.day ? seen.time : `${shortDay(seen.day)}, ${seen.time}`,
    delay: steady ? howLong((Date.parse(seenAt) - at) / 1000) : undefined,
  };
}

type Message = z.infer<typeof newsSchema>["groups"]["messages"][number];

function fromGroup({ id, group, writer, text, sentAt, seenAt, ...sent }: Message) {
  const link = sent.link ?? undefined;
  const { seen, delay, ...out } = times({
    publishedAt: sentAt,
    seenAt: seenAt ?? sentAt,
    steady: true,
  });
  return {
    id: `telegram/${id}`,
    kind: "social" as const,
    app: "telegram" as const,
    title: text,
    summary: "",
    publisher: group,
    by: writer || undefined,
    // The owner picked the group
    followed: true,
    link,
    post: link,
    story: sent.page
      ? {
          link: sent.page,
          site: new URL(sent.page).hostname.replace(/^www\./, ""),
          title: sent.pageTitle || undefined,
        }
      : undefined,
    ...out,
    // Nobody was here to see one that was there before the app started
    ...(seenAt && { seen, delay }),
  };
}

export function realNews(answer: z.infer<typeof newsSchema>, now: Date): News {
  const names = new Map(answer.sources.map(({ name, publisher }) => [name, publisher]));
  const speeds = new Map(answer.speeds.map((speed) => [speed.source, speed]));
  const releases = answer.items.map((item) => ({
    id: item.id,
    kind: "official" as const,
    topic: item.topic,
    title: item.title,
    summary: item.summary,
    publisher: names.get(item.source) ?? item.source,
    link: item.link,
    ...times(item),
  }));
  const headlines = answer.headlines.map((item) => ({
    id: item.id,
    kind: item.official ? ("official" as const) : ("site" as const),
    title: item.title,
    summary: "",
    publisher: item.publisher,
    link: item.link,
    ...times(item),
  }));
  const { messages, ...groups } = answer.groups;
  return {
    today: inNewYork(now).day,
    now: now.getTime(),
    groups,
    releases: [...releases, ...headlines, ...messages.map(fromGroup)].sort((a, b) => b.at - a.at),
    sitesOff: !headlines.some(({ kind }) => kind === "site"),
    calendar: answer.events.map(({ id, title, topic, at }) => {
      const { day, time } = inNewYork(at);
      return { id, title, topic, day, time };
    }),
    collector: {
      running: answer.running,
      alerts: answer.alerts,
      channels: answer.sources.map(({ name, publisher, checkedAt, problem }) => {
        const speed = speeds.get(name);
        return {
          name: publisher,
          checked: checkedAt && inNewYork(checkedAt).exact,
          problem,
          usual: speed ? howLong(speed.medianSeconds) : null,
          slowest: speed ? howLong(speed.slowestSeconds) : null,
          items: speed?.items ?? 0,
        };
      }),
    },
  };
}
