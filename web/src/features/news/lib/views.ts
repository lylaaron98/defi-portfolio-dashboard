import type { Account } from "./following";
import type { Desk, Outlet } from "./outlets";
import type { Release } from "./types";

/** Someone whose posts are read: an outlet, someone this person follows, or both. */
export interface Writer extends Account {
  desk?: Desk;
  followed?: boolean;
}

export type View = "all" | "business" | "world" | "official" | "following";

/** Everyone to read, once each. */
export function writersOf(outlets: Outlet[], followed: Account[]): Writer[] {
  const all = new Map<string, Writer>(outlets.map((each) => [each.did, each]));
  for (const each of followed) {
    all.set(each.did, { ...each, desk: all.get(each.did)?.desk, followed: true });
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
