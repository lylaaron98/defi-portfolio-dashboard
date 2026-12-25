import { LONGEST_PASSWORD, SHORTEST_PASSWORD } from "./password";

const PROBLEMS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don’t match an account.",
  INVALID_EMAIL: "That isn’t an email address.",
  INVALID_PASSWORD: "Your current password isn’t right.",
  BANNED_USER: "This account is blocked. Ask an admin.",
  PASSWORD_TOO_SHORT: `Use at least ${SHORTEST_PASSWORD} characters.`,
  PASSWORD_TOO_LONG: `Use at most ${LONGEST_PASSWORD} characters.`,
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account already has that email.",
};

/** Asks the server to do something with accounts. Gives back what went wrong, or null. */
export async function send(path: string, body: object = {}): Promise<string | null> {
  try {
    const answer = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (answer.ok) return null;
    const { code = "", message } = await answer.json().catch(() => ({}));
    if (PROBLEMS[code]) return PROBLEMS[code];
    if (answer.status === 429) return "Too many tries. Wait a minute, then try again.";
    if (answer.status === 401) return "You’re signed out. Reload the page and sign in again.";
    if (answer.status === 403) return "Your account can’t do that.";
    return message || "That didn’t work. Try again.";
  } catch {
    return "Can’t reach the site. Check your connection and try again.";
  }
}
