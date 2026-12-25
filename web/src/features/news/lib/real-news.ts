/** Turns the engine's answer into what the News page shows. */
import { shortDay } from "@/lib/format";
import { z } from "zod";
import { type News, TOPICS } from "./types";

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
  speeds: z.array(
    z.object({
      source: z.string(),
      items: z.number(),
      medianSeconds: z.number(),
      slowestSeconds: z.number(),
    }),
  ),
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
    z.object({ id: z.string(), title: z.string(), topic: z.enum(TOPICS), at: moment }),
  ),
});

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function inNewYork(at: string | Date) {
  const found = Object.fromEntries(
    parts.formatToParts(new Date(at)).map(({ type, value }) => [type, value]),
  );
  const time = `${found.hour}:${found.minute}`;
  return {
    day: `${found.year}-${found.month}-${found.day}`,
    time,
    exact: `${time}:${found.second}`,
  };
}

export function howLong(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole < 1) return "at once";
  if (whole < 120) return `${whole} second${whole === 1 ? "" : "s"}`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

export function realNews(answer: z.infer<typeof newsSchema>, now: Date): News {
  const names = new Map(answer.sources.map(({ name, publisher }) => [name, publisher]));
  const speeds = new Map(answer.speeds.map((speed) => [speed.source, speed]));
  return {
    today: inNewYork(now).day,
    releases: answer.items.map((item) => {
      const [out, seen] = [inNewYork(item.publishedAt), inNewYork(item.seenAt)];
      const late = (Date.parse(item.seenAt) - Date.parse(item.publishedAt)) / 1000;
      return {
        id: item.id,
        topic: item.topic,
        title: item.title,
        summary: item.summary,
        publisher: names.get(item.source) ?? item.source,
        link: item.link,
        day: out.day,
        published: out.time,
        seen: seen.day === out.day ? seen.time : `${shortDay(seen.day)}, ${seen.time}`,
        delay: item.steady ? howLong(late) : undefined,
      };
    }),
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
