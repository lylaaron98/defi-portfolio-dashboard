import type { Side } from "@/features/dashboard/lib/navigation";
import type { Account } from "./following";
import { readPost } from "./money";
import type { Desk, Outlet } from "./outlets";
import type { Groups, Release } from "./types";

/** Someone whose posts are read: an outlet, someone this person follows, or both. */
export interface Writer extends Account {
  desk?: Desk;
  money?: boolean;
  followed?: boolean;
}

export type View = "all" | "business" | "world" | "officials" | "official" | "following";

/** One site or chat group, everything from one app, or an app that isn't connected. */
export type From = `site:${string}` | `group:${string}` | "bluesky" | "x" | "telegram";

/** Why a platform that people look for has nothing to show. */
export const NOT_CONNECTED: Partial<Record<From, string>> = {
  x: "X isn’t connected. It charges for every post that’s read, so it stays off unless you decide to pay for it.",
};

/** Why nothing from Telegram shows, or null when it's working. */
export function telegramOff(groups: Groups | undefined): string | null {
  if (!groups) return "Telegram groups only show in the app on your own computer, never here.";
  if (groups.state === "starting") return groups.problem ?? "Connecting to Telegram.";
  return groups.problem;
}

export function isFrom(
  from: From | null,
  { app, kind, publisher }: Pick<Release, "app" | "kind" | "publisher">,
): boolean {
  if (!from) return true;
  // Anyone can name a group after a news site
  if (app) return from === app || from === `group:${publisher}`;
  return from === "bluesky" ? kind === "social" : from === `site:${publisher}`;
}

const BOTH: Side[] = ["crypto", "stocks"];

/** A government office publishes about everything, so what it says is read too. A central bank's is always about money. */
const PUBLISHES_ANYTHING = /^White House /;

/** Reads a release, a site's headline or a group's message the way posts are read. Official figures and decisions move everything. */
export function placed(release: Release): Release {
  const { kind, link, publisher, summary, title, topic } = release;
  if (kind === "official" && topic !== "Filings") {
    if (!PUBLISHES_ANYTHING.test(publisher)) return { ...release, sides: BOTH };
    const { money, why } = readPost({ text: title });
    return { ...release, general: !money, desk: "officials", sides: BOTH, why };
  }
  const { money, sides, why } = readPost({ text: title, title: summary, link }, "business", true);
  // From a group the owner picked, so it always shows, and on both sides when it doesn't say
  if (kind === "social") return { ...release, sides, why };
  if (kind === "site") return { ...release, general: !money, sides: sides ?? ["stocks"], why };
  // A filing is always about a share
  return { ...release, sides: sides?.includes("crypto") ? BOTH : ["stocks"], why };
}

/** Whether it belongs on this side of the site. One that doesn't say is on both. */
export const onSide = (side: Side | null, { sides }: Pick<Release, "sides">): boolean =>
  !side || !sides || sides.includes(side);

/** Everyone to read, once each. */
export function writersOf(outlets: Outlet[], followed: Account[]): Writer[] {
  const all = new Map<string, Writer>(outlets.map((each) => [each.did, each]));
  for (const each of followed) {
    const { desk, money } = all.get(each.did) ?? {};
    all.set(each.did, { ...each, desk, money, followed: true });
  }
  return [...all.values()];
}

/** Whether a view shows this. News sites only send their business headlines. */
export function inView(
  view: View,
  { kind, desk, followed }: Pick<Release, "kind" | "desk" | "followed">,
): boolean {
  if (view === "all") return true;
  if (view === "official") return kind === "official";
  if (view === "following") return !!followed;
  return desk === view || (view === "business" && kind === "site");
}
