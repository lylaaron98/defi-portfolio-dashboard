/** One person's two accounts: made-up money to practise with, or their own figures. */
export const ACCOUNTS = ["demo", "real"] as const;
export type AccountInUse = (typeof ACCOUNTS)[number];

/** A cookie, because the server draws each page for one account or the other. It holds nothing else. */
export const COOKIE = "account-in-use";

/** The one that was picked, or null when neither has been yet. */
export function pickedIn(cookies: string | null | undefined): AccountInUse | null {
  for (const each of (cookies ?? "").split(";")) {
    const [name, value] = each.trim().split("=");
    if (name === COOKIE) return ACCOUNTS.find((account) => account === value) ?? null;
  }
  return null;
}
