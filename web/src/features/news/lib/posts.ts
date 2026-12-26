/** Turns what Bluesky says about a post into what the News page shows. */
import { shortDay } from "@/lib/format";
import { z } from "zod";
import { readPost } from "./money";
import { inNewYork } from "./new-york";
import { howLong } from "./real-news";
import type { Release } from "./types";
import type { Writer } from "./views";

const PICTURES = "https://cdn.bsky.app/img/feed_thumbnail/plain";
const VIDEOS = "https://video.bsky.app/watch";

const fileSchema = z.object({ ref: z.object({ $link: z.string().regex(/^[a-z\d]+$/i) }) });
const mediaSchema = z.object({
  external: z
    .object({
      uri: z.string(),
      title: z.string().default(""),
      thumb: fileSchema.optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  images: z
    .array(z.object({ image: fileSchema }))
    .optional()
    .catch(undefined),
  video: fileSchema.optional().catch(undefined),
});
const recordSchema = z.object({
  text: z.string().default(""),
  createdAt: z.string(),
  reply: z.unknown().optional(),
  // A post that quotes another one keeps its own pictures one level down
  embed: mediaSchema
    .extend({ media: mediaSchema.optional().catch(undefined) })
    .optional()
    .catch(undefined),
  facets: z
    .array(z.object({ features: z.array(z.object({ uri: z.string().optional() })) }))
    .optional()
    .catch(undefined),
  // The writer's own warning about what's in it
  labels: z.unknown().optional(),
});

export interface Post {
  id: string;
  did: string;
  key: string;
  text: string;
  at: number;
  /** When this page got it, for one that came while it was listening. */
  seenAt?: number;
  story?: Release["story"];
  picture?: string;
  video?: boolean;
}

/** Shortened links. Where they lead isn't known until they're opened. */
const SHORT = new Set(
  "aje.news bbc.in bit.ly bloom.bg buff.ly cnb.cx cnn.it econ.st fxn.ws mrf.lu n.pr nyti.ms on.ft.com on.wsj.com ow.ly politi.co reut.rs t.co thein.fo tinyurl.com trib.al wapo.st".split(
    " ",
  ),
);

/** A link of any other kind could run code when it's clicked. */
const safe = (link = "") => {
  try {
    const { protocol, hostname, href } = new URL(link);
    const site = SHORT.has(hostname) ? undefined : hostname.replace(/^www\./, "");
    return protocol === "https:" ? { link: href, site } : null;
  } catch {
    return null;
  }
};

const tidy = (text: string) =>
  text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
/** Without the address at the end, which the link under the post already goes to. */
const withoutLink = (text: string) => {
  const kept = text.replace(/\s*(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+\/\S+$/, "");
  return kept === text ? text : kept.replace(/\s*(?:(?:read )?more:|👉)$/i, "");
};
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Null for a reply, or something that can't be read. `marked` is when Bluesky warns about what's in it. */
export function postFrom(
  did: string,
  key: string,
  record: unknown,
  known: string,
  marked = false,
): Post | null {
  const { data } = recordSchema.safeParse(record);
  // The writer's own clock can say anything, so a post never counts as later than Bluesky saw it
  const at = Math.min(Date.parse(data?.createdAt ?? ""), Date.parse(known));
  if (!data || data.reply || Number.isNaN(at)) return null;

  const { external, images, video } = data.embed?.media ?? data.embed ?? {};
  const links = data.facets?.flatMap(({ features }) => features.map(({ uri }) => uri)) ?? [];
  const page = [external?.uri, ...links].map(safe).find(Boolean);
  const title = withoutLink(tidy(external?.title ?? ""));
  const words = page ? withoutLink(tidy(data.text)) : tidy(data.text);
  const text = words || title || "A post without words";
  const [said, named] = [plain(text), plain(title)];
  const repeated = said.startsWith(named) || named.startsWith(said);

  const still = external?.thumb ?? images?.[0]?.image;
  const picture = still
    ? `${PICTURES}/${did}/${still.ref.$link}`
    : video && `${VIDEOS}/${encodeURIComponent(did)}/${video.ref.$link}/thumbnail.jpg`;
  return {
    id: `${did}/${key}`,
    did,
    key,
    text,
    at,
    ...(page && { story: { ...page, title: repeated ? undefined : title } }),
    ...(picture && !marked && !data.labels && { picture, video: !still }),
  };
}

export function asRelease(post: Post, writer: Writer, face?: string): Release {
  const { desk, followed, handle, money, name } = writer;
  const read = readPost(
    { text: post.text, title: post.story?.title, link: post.story?.link },
    desk,
    money,
  );
  const out = inNewYork(post.at);
  const seen = post.seenAt === undefined ? null : inNewYork(post.seenAt);
  const here = `https://bsky.app/profile/${post.did}/post/${encodeURIComponent(post.key)}`;
  return {
    id: `bluesky/${post.id}`,
    kind: "social",
    title: post.text,
    summary: "",
    publisher: name,
    by: `@${handle}`,
    desk,
    // Someone chosen by name always shows
    general: !!desk && !followed && !read.money,
    sides: read.sides,
    why: read.why,
    followed,
    // An outlet's post is there for its story. Anyone else's is there for what they say
    link: (desk && post.story?.link) ?? here,
    post: here,
    story: post.story,
    face,
    picture: post.picture,
    video: post.video,
    at: post.at,
    day: out.day,
    published: out.time,
    seen: seen
      ? seen.day === out.day
        ? seen.time
        : `${shortDay(seen.day)}, ${seen.time}`
      : undefined,
    delay: post.seenAt === undefined ? undefined : howLong((post.seenAt - post.at) / 1000),
  };
}
