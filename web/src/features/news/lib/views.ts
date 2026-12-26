import type { Side } from "@/features/dashboard/lib/navigation";
import type { Share } from "@/features/prices/lib/shares";
import { type Area, AREA_NAMES, AREAS, areasOf, namesOneOf, SECTIONS } from "./areas";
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

export type View = Area | "all" | "flash" | "watchlist" | "officials" | "official" | "following";

/** The choices at the top, in order. Posts never show beside samples, so neither do the ones that only hold posts. */
export function viewsFor(side: Side, posts: boolean): { value: View; label: string }[] {
  return [
    { value: "all", label: "Top stories" },
    { value: "flash", label: "24/7" },
    ...(posts && side === "stocks" ? [{ value: "watchlist" as const, label: "My watchlist" }] : []),
    ...SECTIONS[side].map((area) => ({ value: area, label: AREA_NAMES[area] })),
    ...(posts
      ? [
          { value: "world" as const, label: AREA_NAMES.world },
          { value: "officials" as const, label: "Policy" },
        ]
      : []),
    { value: "official", label: "Official" },
    ...(posts ? [{ value: "following" as const, label: "Following" }] : []),
  ];
}

/** What someone is looking at: a choice at the top, one site or platform, and words to search for. */
export interface Look {
  view: View;
  from: From | null;
  asked: string;
}
export const START: Look = { view: "all", from: null, asked: "" };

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

const isArea = (view: View): view is Area => AREAS.some((area) => area === view);

/** Whether a view shows this. `shares` is the person's own list. */
export function inView(view: View, release: Release, shares: Share[] = []): boolean {
  if (view === "all" || view === "flash") return true;
  if (view === "watchlist") return namesOneOf(shares, release);
  if (view === "official") return release.kind === "official";
  if (view === "following") return !!release.followed;
  if (isArea(view)) return areasOf(release).includes(view);
  return release.desk === view;
}

/** Whether someone's posts could be in a view. What a post is about isn't known until it's read. */
export function mayBeIn(
  view: View,
  { desk, followed }: Pick<Writer, "desk" | "followed">,
): boolean {
  if (view === "official") return false;
  if (view === "following") return !!followed;
  if (view === "world" || view === "officials") return desk === view;
  return true;
}
