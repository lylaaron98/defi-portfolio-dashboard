"use client";

/*
 * Posts from news outlets' own Bluesky accounts and from anyone this person follows. The browser asks Bluesky
 * itself, so nothing goes through the site and nothing is stored. It asks for recent posts once, listens for new
 * ones, and asks for older ones only when someone scrolls down to them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { PUBLIC } from "./following";
import { asRelease, type Post, postFrom } from "./posts";
import type { Release } from "./types";
import { type From, inView, isFrom, type View, type Writer } from "./views";

const STREAMS = ["jetstream.us-east.bsky.network", "jetstream.us-west.bsky.network"];
const RECENT = 30;
const OLDER = 50;
/** Someone can scroll for as long as they like, but the page can't grow for ever. */
const MOST_KEPT = 5_000;
/** After a break, how many pages to go back for what one writer posted in it. */
const MOST_MISSED = 10;
/** Everyone whose posts stop within this long of each other is asked together. */
const TOGETHER = 3 * 3_600_000;
const LONGEST_PAUSE = 60_000;
const LONGEST_WAIT = 10_000;
const POSTS = "app.bsky.feed.post";

const pageSchema = z.object({
  cursor: z.string().optional(),
  feed: z.array(
    z.object({
      post: z.object({
        uri: z.string(),
        author: z.object({ did: z.string(), avatar: z.string().optional() }),
        record: z.unknown(),
        indexedAt: z.string(),
        labels: z.array(z.unknown()).optional(),
      }),
      reason: z.object({ indexedAt: z.string().optional() }).optional(),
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

/** How far back one writer's posts go so far. */
interface Reach {
  /** Where to carry on, or nothing once there's no more. */
  cursor?: string;
  oldest: number;
  face?: string;
}

interface Known {
  /** Newest first. */
  posts: Post[];
  reach: Record<string, Reach>;
}

async function pageOf(did: string, limit: number, signal: AbortSignal, cursor?: string) {
  const asked = new URLSearchParams({ actor: did, limit: `${limit}`, filter: "posts_no_replies" });
  if (cursor) asked.set("cursor", cursor);
  const response = await fetch(`${PUBLIC}/app.bsky.feed.getAuthorFeed?${asked}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(LONGEST_WAIT)]),
  });
  if (!response.ok) throw new Error("Bluesky refused.");
  const page = pageSchema.parse(await response.json());
  let oldest = Infinity;
  let face: string | undefined;
  const posts = page.feed.flatMap(({ post, reason }) => {
    // Something passed on from another account isn't theirs, but it does say how far back this goes
    const passedOn = reason || post.author.did !== did;
    const found = passedOn
      ? null
      : postFrom(
          did,
          post.uri.split("/").pop() ?? "",
          post.record,
          post.indexedAt,
          !!post.labels?.length,
        );
    const at = found?.at ?? Date.parse(reason?.indexedAt ?? "");
    if (at < oldest) oldest = at;
    if (!passedOn) face = post.author.avatar;
    return found ? [found] : [];
  });
  // Without a time to go by, there's no telling where the next page belongs
  const more = Number.isFinite(oldest) ? page.cursor : undefined;
  return { posts, cursor: more, oldest, face };
}

/** A writer's latest posts, going back to `since` when some of what's missing came before a break. */
async function latest(did: string, signal: AbortSignal, since?: number) {
  const first = await pageOf(did, RECENT, signal);
  let last = first;
  const posts = [...first.posts];
  for (let at = 0; since && last.cursor && last.oldest > since && at < MOST_MISSED; at += 1) {
    last = await pageOf(did, OLDER, signal, last.cursor);
    posts.push(...last.posts);
  }
  return { ...last, posts, face: first.face };
}

/** Adds posts, newest first. One that's already there keeps when it was seen. */
export function withPosts(before: Post[], more: Post[]): Post[] {
  const all = new Map(before.map((post) => [post.id, post]));
  for (const post of more)
    all.set(post.id, { ...post, seenAt: all.get(post.id)?.seenAt ?? post.seenAt });
  return [...all.values()].sort((a, b) => b.at - a.at);
}

const made = new WeakMap<Post, { writer: Writer; face?: string; release: Release }>();

/** The same post gives the same item, so what's been worked out about it holds. */
function releaseOf(post: Post, writer: Writer, face?: string): Release {
  const before = made.get(post);
  if (before?.writer === writer && before.face === face) return before.release;
  const release = asRelease(post, writer, face);
  made.set(post, { writer, face, release });
  return release;
}

export type Listening = "off" | "starting" | "on" | "trying";

/** What the feed needs to go further back. */
export interface Past {
  /**
   * Everything later than this has been loaded, for what a view shows from one place or all of them. Anything older could still have posts
   * missing in between, so it isn't shown yet. Minus infinity when there's nothing more to load.
   */
  loadedTo: (view: View, from?: From | null) => number;
  older: (view: View, from?: From | null) => void;
  loading: boolean;
  /** Older posts didn't come, so asking again is up to the person. */
  failed: boolean;
  /** This page holds as many as it should. */
  full: boolean;
}

/** Posts by these writers, kept up to date while the page is open. */
export function useBluesky(writers: Writer[]) {
  const [known, setKnown] = useState<Known>({ posts: [], reach: {} });
  const [open, setOpen] = useState<"starting" | "on" | "trying">("starting");
  const [silent, setSilent] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const now = useRef(known);
  const busy = useRef(false);
  const over = useRef<AbortController | null>(null);
  const names = writers.map(({ did }) => did).join(" ");

  const change = useCallback((how: (before: Known) => Known) => {
    now.current = how(now.current);
    setKnown(now.current);
  }, []);

  useEffect(() => {
    if (!names) return;
    const dids = names.split(" ");
    const ending = new AbortController();
    over.current = ending;
    let stream: WebSocket | undefined;
    let again: ReturnType<typeof setTimeout>;
    let failures = 0;

    const lookBack = async () => {
      const { posts, reach } = now.current;
      const found = await Promise.allSettled(
        dids.map((did) =>
          latest(did, ending.signal, reach[did] && posts.find((post) => post.did === did)?.at),
        ),
      );
      if (ending.signal.aborted) return;
      change((before) => {
        const after = { ...before.reach };
        const more = found.flatMap((each, at) => {
          if (each.status === "rejected") return [];
          const { posts: got, cursor, oldest, face } = each.value;
          const already = after[dids[at]];
          after[dids[at]] = already ? { ...already, face } : { cursor, oldest, face };
          return got;
        });
        return { posts: withPosts(before.posts, more), reach: after };
      });
      setSilent(dids.filter((_, at) => found[at].status === "rejected"));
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
        const gone = `${did}/${rkey}`;
        change((before) => ({ ...before, posts: before.posts.filter(({ id }) => id !== gone) }));
        return;
      }
      const post = postFrom(did, rkey, record, time);
      if (!post) return;
      const seenAt = operation === "create" ? Math.max(Date.now(), post.at) : undefined;
      change((before) => ({ ...before, posts: withPosts(before.posts, [{ ...post, seenAt }]) }));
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
  }, [names, change]);

  const { posts, reach } = known;
  const releases = useMemo(() => {
    const by = new Map(writers.map((writer) => [writer.did, writer]));
    return posts.flatMap((post) => {
      const writer = by.get(post.did);
      return writer ? [releaseOf(post, writer, reach[post.did]?.face)] : [];
    });
  }, [writers, posts, reach]);

  const past = useMemo((): Past => {
    const more = (view: View, from: From | null) =>
      writers.filter(
        (writer) =>
          inView(view, { kind: "social", ...writer }) &&
          isFrom(from, { kind: "social", publisher: writer.name }) &&
          reach[writer.did]?.cursor,
      );
    const full = posts.length >= MOST_KEPT;
    const loadedTo = (view: View, from: From | null = null) =>
      Math.max(-Infinity, ...more(view, from).map(({ did }) => reach[did].oldest));
    const older = async (view: View, from: From | null) => {
      const signal = over.current?.signal;
      const until = loadedTo(view, from) - TOGETHER;
      const asked = more(view, from).filter(({ did }) => reach[did].oldest > until);
      if (busy.current || !signal || !asked.length || full) return;
      busy.current = true;
      setLoading(true);
      setFailed(false);
      const found = await Promise.allSettled(
        asked.map(({ did }) => pageOf(did, OLDER, signal, reach[did].cursor)),
      );
      busy.current = false;
      setLoading(false);
      if (signal.aborted) return;
      change((before) => {
        const after = { ...before.reach };
        const got = found.flatMap((each, at) => {
          if (each.status === "rejected") return [];
          const { did } = asked[at];
          const { posts: page, cursor, oldest } = each.value;
          after[did] = { ...after[did], cursor, oldest: Math.min(oldest, after[did].oldest) };
          return page;
        });
        return { posts: withPosts(before.posts, got), reach: after };
      });
      setFailed(found.some(({ status }) => status === "rejected"));
    };
    return {
      loadedTo,
      older: (view, from = null) => void older(view, from),
      loading,
      failed,
      full,
    };
  }, [writers, posts, reach, loading, failed, change]);

  return { posts: releases, listening: (names ? open : "off") as Listening, silent, past };
}
