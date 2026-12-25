/*
 * Signs in to moomoo with permission to read prices, from the live site. The owner approves it on
 * moomoo's own page, so the app never sees a password. The engine has its own copy of these rules in
 * `adapters/moomoo/sign_in.py`, and both refuse anything wider than reading prices.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { PriceProblem } from "./price-problem";
import { forgetPending, read, renewApproval, saveApproval, savePending } from "./store";

export const BASE = "https://webapi.moomoo.com";
const PRICES_ONLY = "quote:read";
const AGAIN = "Connect again on the Settings page.";
/** moomoo's own example. Nothing answers there on a phone, so the address is copied instead. */
export const COPIED = "http://localhost:60355/callback";
/** Longer than moomoo's own five minutes for a code, to leave time to sign in first. */
const PENDING_FOR = 15 * 60_000;
/** An access token is renewed this long before it ends. */
const EARLY = 5 * 60_000;

const pendingSchema = z.object({
  client: z.string(),
  verifier: z.string(),
  state: z.string(),
  back: z.string(),
  at: z.number(),
});
const savedSchema = z.object({
  id: z.string(),
  client: z.string(),
  refresh: z.string(),
  access: z.string(),
  /** In milliseconds since 1970. */
  ends: z.number(),
  since: z.number(),
});
export type Approval = z.infer<typeof savedSchema>;

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.coerce.number().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});

const random = (bytes: number) => randomBytes(bytes).toString("base64url");

async function post(path: string, body: string | URLSearchParams, type: string) {
  let answer: Response;
  try {
    answer = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": type },
      body,
      cache: "no-store",
      // Following a redirect would send the token wherever it points
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PriceProblem("Can’t reach moomoo. Try again in a minute.");
  }
  if (answer.status === 400 || answer.status === 401) return null;
  if (!answer.ok) throw new PriceProblem(`moomoo answered with error ${answer.status}.`);
  return (await answer.json().catch(() => null)) as unknown;
}

async function token(form: Record<string, string>) {
  const content = await post(
    "/oauth2/token",
    new URLSearchParams(form),
    "application/x-www-form-urlencoded",
  );
  if (content === null) throw new PriceProblem(`moomoo didn’t accept the sign-in. ${AGAIN}`);
  const found = tokenSchema.safeParse(content);
  if (!found.success) throw new PriceProblem("moomoo’s answer to the sign-in can’t be read.");
  return found.data;
}

function checkPricesOnly(scope: string | undefined) {
  const granted = (scope ?? "").split(/\s+/).filter(Boolean);
  // `accid` only says which accounts another permission covers, so it does nothing alone
  const wider = granted.filter((name) => name !== PRICES_ONLY && !name.startsWith("accid:"));
  if (wider.length) {
    throw new PriceProblem("That approval allowed more than reading prices.", "wide");
  }
  if (!granted.includes(PRICES_ONLY)) {
    throw new PriceProblem("That approval didn’t include reading prices.", "refused");
  }
}

/** Gives moomoo's own address to approve at. `back` is where moomoo sends the browser afterwards. */
export async function start(userId: string, back: string): Promise<string> {
  const content = await post(
    "/oauth2/register",
    JSON.stringify({
      redirect_uris: [back],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_name: "Price viewer",
    }),
    "application/json",
  );
  const found = z.object({ client_id: z.string().min(1) }).safeParse(content);
  if (!found.success) {
    throw new PriceProblem("moomoo didn’t accept this site’s address. Use the other way below.");
  }
  const client = found.data.client_id;
  const verifier = random(48);
  const state = random(24);
  await savePending(userId, { client, verifier, state, back, at: Date.now() });
  const asked = new URLSearchParams({
    client_id: client,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    redirect_uri: back,
    response_type: "code",
    state,
  });
  return `${BASE}/oauth2/authorize/confirm?${asked}`;
}

const same = (one: string, other: string) => {
  const [a, b] = [one, other].map((text) => createHash("sha256").update(text).digest());
  return timingSafeEqual(a, b);
};

/** Swaps the code moomoo sent back for a permission, and keeps it only if it's for prices alone. */
export async function finish(userId: string, answer: URLSearchParams, back: string) {
  const pending = pendingSchema.safeParse(await read(userId, "pending")).data;
  // Another page could send a browser here, but it wouldn't know the state
  if (
    !pending ||
    pending.back !== back ||
    Date.now() - pending.at > PENDING_FOR ||
    !same(answer.get("state") ?? "", pending.state)
  ) {
    throw new PriceProblem("That sign-in has ended, or isn’t the latest one. Start it again.");
  }
  // Each one is used once, whatever comes of it
  await forgetPending(userId);
  const code = answer.get("code");
  if (!code) throw new PriceProblem("moomoo says it wasn’t approved.", "refused");
  const given = await token({
    grant_type: "authorization_code",
    code,
    client_id: pending.client,
    redirect_uri: back,
    code_verifier: pending.verifier,
  });
  checkPricesOnly(given.scope);
  if (!given.refresh_token) {
    throw new PriceProblem("moomoo didn’t give a sign-in that can be kept.");
  }
  const approval: Approval = {
    id: random(12),
    client: pending.client,
    refresh: given.refresh_token,
    access: given.access_token,
    ends: Date.now() + given.expires_in * 1000,
    since: Date.now(),
  };
  await saveApproval(userId, approval);
}

export async function approvalOf(userId: string): Promise<Approval | null> {
  return savedSchema.safeParse(await read(userId, "saved")).data ?? null;
}

/** An approval whose access token still works. `refused` means moomoo has just turned it down. */
export async function fresh(userId: string, held: Approval, refused = false): Promise<Approval> {
  if (!refused && held.ends - Date.now() > EARLY) return held;
  const given = await token({
    grant_type: "refresh_token",
    refresh_token: held.refresh,
    client_id: held.client,
  });
  // moomoo may leave this out when nothing changed since the sign-in, which was checked then
  if (given.scope !== undefined) checkPricesOnly(given.scope);
  const renewed: Approval = {
    ...held,
    refresh: given.refresh_token ?? held.refresh,
    access: given.access_token,
    ends: Date.now() + given.expires_in * 1000,
  };
  await renewApproval(userId, held, renewed);
  return renewed;
}
