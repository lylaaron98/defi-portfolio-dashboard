/*
 * Accounts, passwords and sessions, kept by Better Auth in the web app's own tables.
 * `scripts/accounts.mjs` runs this file with Node alone, so it imports with full file names.
 */
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { createAccessControl } from "better-auth/plugins/access";
import { Pool, type PoolConfig } from "pg";
import { isRole } from "../../features/accounts/lib/access.ts";
import { LONGEST_PASSWORD, SHORTEST_PASSWORD } from "../../features/accounts/lib/password.ts";

const DAY = 24 * 60 * 60;
const ON_THIS_COMPUTER = ["localhost", "127.0.0.1", "[::1]"];

/** A hosted database is always encrypted and its certificate checked, whatever the address asks for. */
export function databaseSettings(address: string): PoolConfig {
  const url = new URL(address);
  url.search = "";
  return {
    connectionString: url.href,
    ssl: ON_THIS_COMPUTER.includes(url.hostname) ? false : { rejectUnauthorized: true },
    max: 3,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 5_000,
  };
}

// Only what the Accounts page does. Nobody can sign in as somebody else.
const control = createAccessControl({
  user: ["create", "list", "set-role", "ban", "delete", "set-password"],
  session: [],
});
const roles = {
  admin: control.newRole({
    user: ["create", "list", "set-role", "ban", "delete", "set-password"],
    session: [],
  }),
  member: control.newRole({ user: [], session: [] }),
  viewer: control.newRole({ user: [], session: [] }),
};

const refuse = (message: string) => new APIError("BAD_REQUEST", { message });

export function createAuth({ database, secret }: { database: string; secret: string }) {
  const hosted = Boolean(process.env.VERCEL);
  const pool = new Pool(databaseSettings(database));
  // Without this, a dropped idle connection would stop the whole app
  pool.on("error", () => console.error("The accounts database dropped a connection."));

  return betterAuth({
    appName: "PulseFi",
    secret,
    database: pool,
    telemetry: { enabled: false },
    baseURL: {
      allowedHosts: hosted
        ? [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL].filter(
            (host) => host !== undefined,
          )
        : ["localhost:*", "127.0.0.1:*"],
      protocol: hosted ? "https" : "http",
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: SHORTEST_PASSWORD,
      maxPasswordLength: LONGEST_PASSWORD,
    },
    // Asked for on every page, so blocking someone or changing their role works straight away
    session: { expiresIn: 7 * DAY, disableSessionRefresh: true, cookieCache: { enabled: false } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    advanced: {
      useSecureCookies: hosted,
      // Better Auth drops these checks by itself when it thinks a test is running
      disableOriginCheck: false,
      disableCSRFCheck: false,
      // Vercel writes this one itself, so a visitor can't pretend to be somewhere else
      ipAddress: { ipAddressHeaders: [hosted ? "x-vercel-forwarded-for" : "x-forwarded-for"] },
    },
    plugins: [
      admin({
        ac: control,
        roles,
        adminRoles: ["admin"],
        defaultRole: "viewer",
        bannedUserMessage: "This account is blocked.",
      }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (!ctx.path?.startsWith("/admin/")) return;
        const { userId, role, password } = ctx.body ?? {};
        const adding = ctx.path === "/admin/create-user";
        // Better Auth checks the length everywhere but here
        if (adding && String(password ?? "").length < SHORTEST_PASSWORD) {
          throw refuse(`Use at least ${SHORTEST_PASSWORD} characters.`);
        }
        if ((adding || ctx.path === "/admin/set-role") && !isRole(role)) {
          throw refuse("Pick one of the roles.");
        }
        // Whoever makes a change stays an admin, so there's always one left
        const own = userId === undefined ? null : await getSessionFromCtx(ctx);
        if (own && own.user.id === String(userId)) {
          throw refuse("You can’t change your own account here.");
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const failed = ctx.context.returned instanceof Error;
        if (ctx.path !== "/admin/set-user-password" || failed) return;
        // Whoever knew the old password is signed out
        await ctx.context.internalAdapter.deleteUserSessions(String(ctx.body.userId));
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
