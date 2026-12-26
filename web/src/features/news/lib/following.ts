"use client";

import { kept } from "@/lib/kept";
import { z } from "zod";

/** Bluesky's own address for reading what's public. It needs no key or account. */
export const PUBLIC = "https://public.api.bsky.app/xrpc";
export const MOST = 100;
const LONGEST_WAIT = 8_000;

const accountSchema = z.object({
  /** The account's lasting name. Its handle can change. */
  did: z.string().regex(/^did:[a-z]+:[\w.:%-]+$/),
  handle: z.string(),
  name: z.string(),
});
export type Account = z.infer<typeof accountSchema>;

/** Who this person follows on the News page. Only this browser knows. */
export const following = kept<Account[]>("news-following", z.array(accountSchema).max(MOST), []);

/** What went wrong, in words for the page. */
export class NotFollowed extends Error {}

/** The handle or lasting name in a pasted link or in something typed, or null. */
export function nameIn(text: string): string | null {
  const given = text.trim();
  const named = /^(?:https?:\/\/)?bsky\.app\/profile\/([^/?#]+)/i.exec(given)?.[1] ?? given;
  const name = named.replace(/^@/, "");
  if (/^did:[a-z]+:[\w.:%-]+$/.test(name)) return name;
  return /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]*$/i.test(name)
    ? name.toLowerCase()
    : null;
}

const profileSchema = z.object({
  did: accountSchema.shape.did,
  handle: z.string(),
  displayName: z.string().optional(),
  labels: z.array(z.object({ val: z.string() })).default([]),
});

/** Finds the account and follows it. Throws NotFollowed. */
export async function follow(text: string): Promise<Account> {
  if (/^(?:https?:\/\/)?(?:www\.)?(?:x\.com|twitter\.com|t\.me)\//i.test(text.trim())) {
    throw new NotFollowed("Only Bluesky works so far. X and Telegram aren’t connected.");
  }
  const name = nameIn(text);
  if (!name) throw new NotFollowed("Paste a link such as https://bsky.app/profile/bsky.app.");
  let response: Response;
  let content: unknown;
  try {
    response = await fetch(
      `${PUBLIC}/app.bsky.actor.getProfile?actor=${encodeURIComponent(name)}`,
      {
        signal: AbortSignal.timeout(LONGEST_WAIT),
      },
    );
    content = await response.json();
  } catch {
    throw new NotFollowed("Bluesky isn’t answering right now. Try again in a minute.");
  }
  if (response.status === 400) throw new NotFollowed("Bluesky has no account with that name.");
  const profile = profileSchema.safeParse(content);
  if (!response.ok || !profile.success) {
    throw new NotFollowed("Bluesky isn’t answering right now. Try again in a minute.");
  }
  const { did, handle, displayName, labels } = profile.data;
  // Bluesky lets people ask apps not to show their posts to anyone who isn't signed in to it
  if (labels.some(({ val }) => val === "!no-unauthenticated")) {
    throw new NotFollowed("This person only shows posts to people signed in to Bluesky.");
  }
  const now = following.current();
  if (now.some((each) => each.did === did)) throw new NotFollowed("You already follow them here.");
  if (now.length >= MOST) throw new NotFollowed(`You can follow up to ${MOST} accounts here.`);
  const account = { did, handle, name: displayName?.trim() || handle };
  following.save([...now, account]);
  return account;
}

export const unfollow = (did: string) =>
  following.save(following.current().filter((each) => each.did !== did));
