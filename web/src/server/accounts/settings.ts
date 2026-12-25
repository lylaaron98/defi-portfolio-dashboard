/*
 * Sign-in needs two settings. With neither, the app stays open and only has samples to show. With
 * one missing or wrong it stays shut, so a mistake never opens it.
 */
export type SignInSettings =
  | { state: "off" | "broken" }
  | { state: "on"; database: string; secret: string };

const SHORTEST_SECRET = 32;

export function signInSettings(
  from: Record<string, string | undefined> = process.env,
): SignInSettings {
  const database = from.SIGN_IN_DATABASE_URL?.trim() ?? "";
  const secret = from.SIGN_IN_SECRET?.trim() ?? "";
  if (!database && !secret) return { state: "off" };
  const usable = /^postgres(ql)?:\/\//.test(database) && URL.canParse(database);
  if (!usable || secret.length < SHORTEST_SECRET) return { state: "broken" };
  return { state: "on", database, secret };
}
