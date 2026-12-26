"use client";

/*
 * Posts from the Bluesky accounts someone follows. The browser asks Bluesky itself, so nothing goes through
 * the site and nothing is stored. It asks for recent posts once, then listens for new ones.
 */
import { shortDay } from "@/lib/format";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { type Account, PUBLIC } from "./following";
import { inNewYork } from "./new-york";
import { howLong } from "./real-news";
import type { Release } from "./types";

const STREAMS = ["jetstream.us-east.bsky.network", "jetstream.us-west.bsky.network"];
const RECENT = 20;
/** A page left open all day shouldn't grow for ever. */
const MOST_KEPT = 500;
const LONGEST_PAUSE = 60_000;
const POSTS = "app.bsky.feed.post";

const recordSchema = z.object({
  text: z.string().default(""),
  createdAt: z.string(),
  reply: z.unknown().optional(),
  embed: z
    .object({ external: z.object({ title: z.string() }).optional().catch(undefined) })
    .optional()
    .catch(undefined),
});

const listSchema = z.object({
  feed: z.array(
    z.object({
      post: z.object({
        uri: z.string(),
        author: z.object({ did: z.string() }),
        record: z.unknown(),
        indexedAt: z.string(),
      }),
    }),
  ),
});

const messageSchema = z.object({
  payload: z.object({
    did: z.string(),
    collection: z.literal(POSTS),
    operation: z.enum(["create", "update", "delete"]),
    rkey: z.string(),
    // A deleted post comes without one
    record: z.unknown().optional(),
    time: z.string(),
  }),
});

export interface Post {
  id: string;
  did: string;
  key: string;
  text: string;
  at: number;
  /** When this page got it, for one that came while it was listening. */
  seenAt?: number;
}

/** Null for a reply, or something that can't be read. */
function postFrom(did: string, key: string, record: unknown, known: string): Post | null {
  const { data } = recordSchema.safeParse(record);
  // The writer's own clock can say anything, so a post never counts as later than Bluesky saw it
  const at = Math.min(Date.parse(data?.createdAt ?? ""), Date.parse(known));
  if (!data || data.reply || Number.isNaN(at)) return null;
  const words = (data.text || data.embed?.external?.title || "").replace(/\s+/g, " ").trim();
  return { id: `${did}/${key}`, did, key, text: words || "A post without words", at };
}

async function recent(did: string, signal: AbortSignal): Promise<Post[]> {
  const asked = new URLSearchParams({ actor: did, limit: `${RECENT}`, filter: "posts_no_replies" });
  const response = await fetch(`${PUBLIC}/app.bsky.feed.getAuthorFeed?${asked}`, { signal });
  if (!response.ok) throw new Error("Bluesky refused.");
  return listSchema.parse(await response.json()).feed.flatMap(({ post }) => {
    // Something passed on from another account isn't theirs
    if (post.author.did !== did) return [];
    const found = postFrom(did, post.uri.split("/").pop() ?? "", post.record, post.indexedAt);
    return found ? [found] : [];
  });
}

/** Adds posts, newest first. One that's already there keeps when it was seen. */
export function withPosts(before: Post[], more: Post[]): Post[] {
  const all = new Map(before.map((post) => [post.id, post]));
  for (const post of more)
    all.set(post.id, { ...post, seenAt: all.get(post.id)?.seenAt ?? post.seenAt });
  return [...all.values()].sort((a, b) => b.at - a.at).slice(0, MOST_KEPT);
}

export function asRelease(post: Post, { handle, name }: Account): Release {
  const out = inNewYork(post.at);
  const seen = post.seenAt === undefined ? null : inNewYork(post.seenAt);
  return {
    id: `bluesky/${post.id}`,
    kind: "social",
    title: post.text,
    summary: "",
    publisher: name,
    by: `@${handle}`,
    link: `https://bsky.app/profile/${post.did}/post/${encodeURIComponent(post.key)}`,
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

export type Listening = "off" | "starting" | "on" | "trying";

/** Posts from these accounts, kept up to date while the page is open. */
export function useBluesky(accounts: Account[]) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [open, setOpen] = useState<"starting" | "on" | "trying">("starting");
  const names = accounts.map(({ did }) => did).join(" ");

  useEffect(() => {
    if (!names) return;
    const dids = names.split(" ");
    const ending = new AbortController();
    let stream: WebSocket | undefined;
    let again: ReturnType<typeof setTimeout>;
    let failures = 0;

    const lookBack = async () => {
      const found = await Promise.allSettled(dids.map((did) => recent(did, ending.signal)));
      if (ending.signal.aborted) return;
      const good = found.flatMap((each) => (each.status === "fulfilled" ? each.value : []));
      setPosts((before) => withPosts(before, good));
    };

    const hear = ({ data }: MessageEvent<string>) => {
      let content: unknown;
      try {
        content = JSON.parse(data);
      } catch {
        return;
      }
      const message = messageSchema.safeParse(content).data?.payload;
      if (!message || !dids.includes(message.did)) return;
      const { did, operation, record, rkey, time } = message;
      if (operation === "delete") {
        setPosts((before) => before.filter(({ id }) => id !== `${did}/${rkey}`));
        return;
      }
      const post = postFrom(did, rkey, record, time);
      if (!post) return;
      const seenAt = operation === "create" ? Math.max(Date.now(), post.at) : undefined;
      setPosts((before) => withPosts(before, [{ ...post, seenAt }]));
    };

    const listen = () => {
      const asked = new URLSearchParams({ collections: POSTS, kinds: "commit" });
      for (const did of dids) asked.append("dids", did);
      const host = STREAMS[failures % STREAMS.length];
      stream = new WebSocket(`wss://${host}/xrpc/network.bsky.jetstream.subscribeEvents?${asked}`);
      stream.onmessage = hear;
      stream.onopen = () => {
        failures = 0;
        setOpen("on");
        // After it's listening, so nothing falls between the two
        void lookBack();
      };
      stream.onclose = () => {
        if (ending.signal.aborted) return;
        failures += 1;
        setOpen("trying");
        // Recent posts come another way, so they can still show when this one is down
        if (failures === 1) void lookBack();
        again = setTimeout(listen, Math.min(LONGEST_PAUSE, 1_000 * 2 ** (failures - 1)));
      };
    };
    listen();
    return () => {
      ending.abort();
      clearTimeout(again);
      stream?.close();
    };
  }, [names]);

  const releases = useMemo(() => {
    const known = new Map(accounts.map((account) => [account.did, account]));
    return posts.flatMap((post) => {
      const account = known.get(post.did);
      return account ? [asRelease(post, account)] : [];
    });
  }, [accounts, posts]);
  return { posts: releases, listening: (names ? open : "off") as Listening };
}
