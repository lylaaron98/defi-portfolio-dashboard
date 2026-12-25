/*
 * Every page and route asks here before it answers. A layout isn't enough, because it isn't drawn
 * again when you move between pages. A test checks that none forgets.
 */
import {
  type Account,
  type Area,
  type Page,
  PAGES,
  isRole,
  reaches,
} from "@/features/accounts/lib/access";
import { ROUTES } from "@/lib/constants/routes";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { type Auth, createAuth } from "./create-auth";
import { signInSettings } from "./settings";

export type Visitor =
  | { state: "off" | "out" | "broken"; account: null }
  | { state: "in"; account: Account };

let made: { key: string; auth: Auth } | undefined;

/** Null unless sign-in is fully set up. */
export function accounts(): Auth | null {
  const settings = signInSettings();
  if (settings.state !== "on") return null;
  const key = `${settings.database} ${settings.secret}`;
  if (made?.key !== key) made = { key, auth: createAuth(settings) };
  return made.auth;
}

/** Who's asking. A failure counts as broken, never as signed in. */
export const visitor = cache(async (): Promise<Visitor> => {
  // Asked first, so that no page is drawn once for everyone while the app is built
  const asked = await headers();
  const { state } = signInSettings();
  if (state === "off") return { state: "off", account: null };
  try {
    const session = await accounts()?.api.getSession({ headers: new Headers(asked) });
    if (session === undefined) return { state: "broken", account: null };
    if (!session || session.user.banned || !isRole(session.user.role)) {
      return { state: "out", account: null };
    }
    const { id, name, email, role } = session.user;
    return { state: "in", account: { id, name, email, role } };
  } catch {
    console.error("Sign-in can’t be checked. The accounts database may be out of reach.");
    return { state: "broken", account: null };
  }
});

/** Sends anyone who can't see this page somewhere they can. */
export async function guardPage(page: Page): Promise<Account | null> {
  const { state, account } = await visitor();
  if (state === "out" || state === "broken") {
    redirect(`${ROUTES.LOGIN}?next=${encodeURIComponent(page)}`);
  }
  if (!reaches(account, PAGES[page])) redirect(ROUTES.MARKETS);
  return account;
}

/** An answer to send instead when the visitor can't use this route, or null when they can. */
export async function refusal(area: Area): Promise<Response | null> {
  const { state, account } = await visitor();
  const answer = (problem: string, status: number) =>
    Response.json({ problem }, { status, headers: { "Cache-Control": "no-store" } });
  if (state === "broken") return answer("Sign-in isn’t working right now.", 503);
  if (state === "out") return answer("Sign in first.", 401);
  return reaches(account, area) ? null : answer("Your account can’t use this.", 403);
}
