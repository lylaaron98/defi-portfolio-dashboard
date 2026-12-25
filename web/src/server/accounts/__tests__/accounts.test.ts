// @vitest-environment node
// SYNTHETIC: every name, email address and password here is made up
import { type Page, PAGES, type Role, ROLES, opens } from "@/features/accounts/lib/access";
import { POST } from "@/app/api/auth/[...path]/route";
import { GET as portfolio } from "@/app/api/portfolio/route";
import { GET as live } from "@/app/api/prices/live/route";
import { GET as prices } from "@/app/api/prices/route";
import { GET as aiReady, POST as readFigures } from "@/app/api/read-figures/route";
import { guardPage, visitor } from "@/server/accounts";
import { listAccounts } from "@/server/accounts/list-accounts";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { Client } from "pg";
import { databaseSettings } from "../create-auth";
import { signInSettings } from "../settings";
import { makeTables, SECRET, testDatabase } from "./test-database";

const SITE = "http://localhost:3000";
const PASSWORD = "made-up-password";
let cookie = "";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000", cookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`went to ${to}`);
  },
}));

let database: Awaited<ReturnType<typeof testDatabase>>;
let db: Client;
const ids = {} as Record<Role, string>;
const cookies = {} as Record<Role, string>;
// Each caller has its own address, so one test's tries don't count against another
let callers = 0;

const ask = (doing: string, body: object = {}, headers: Record<string, string> = {}) =>
  POST(
    new Request(`${SITE}/api/auth/${doing}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "localhost:3000",
        origin: SITE,
        cookie,
        "x-forwarded-for": `10.0.0.${++callers}`,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
const signIn = async (email: string, password = PASSWORD, headers = {}) => {
  const answer = await ask("sign-in/email", { email, password }, { cookie: "", ...headers });
  const set = answer.headers.getSetCookie();
  return { answer, set, cookie: set.map((each) => each.split(";")[0]).join("; ") };
};
const as = (role: Role) => void (cookie = cookies[role]);
const addAccount = async (email: string, role: Role, password = PASSWORD) => {
  as("admin");
  const answer = await ask("admin/create-user", { email, name: `Sample ${role}`, password, role });
  expect(answer.status).toBe(200);
  return (await answer.json()).user.id as string;
};
/** Runs the owner's command as they would, with these answers typed in. */
const setUp = (...typed: string[]) =>
  spawnSync(process.execPath, ["scripts/accounts.mjs"], {
    input: typed.map((line) => `${line}\n`).join(""),
    encoding: "utf8",
  });

beforeAll(async () => {
  database = await testDatabase();
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("SIGN_IN_DATABASE_URL", database.database);
  vi.stubEnv("SIGN_IN_SECRET", SECRET);
  await makeTables(database.database);
  db = new Client({ connectionString: database.database });
  await db.connect();
  const made = setUp("admin@example.com", "Sample admin", PASSWORD, PASSWORD);
  expect(made.stderr).toBe("");
  cookies.admin = (await signIn("admin@example.com")).cookie;
  as("admin");
  ids.admin = (await visitor()).account!.id;
  for (const role of ["member", "viewer"] as const) {
    ids[role] = await addAccount(`${role}@example.com`, role);
    cookies[role] = (await signIn(`${role}@example.com`)).cookie;
  }
}, 60_000);
afterAll(async () => {
  await db?.end();
  await database?.remove();
});
beforeEach(() => {
  cookie = "";
  vi.stubEnv("REAL_PRICES", undefined);
  vi.stubEnv("SIGN_IN_DATABASE_URL", database.database);
  vi.stubEnv("SIGN_IN_SECRET", SECRET);
});

const files = (folder: string, name: string) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === name)
    .map((file) => file.replaceAll(path.sep, "/"));

describe("nothing is left unguarded", () => {
  it("has a check in every page, for that page's own address", () => {
    const found = files("src/app/dashboard", "page.tsx");
    const addresses = found.map((file) => {
      const text = readFileSync(`src/app/dashboard/${file}`, "utf8");
      const [, key] = text.match(/await guardPage\(ROUTES\.(\w+)\)/) ?? [];
      const address = `/dashboard/${path.posix.dirname(file)}`.replace(/\/\.$/, "");
      const slug = address.split("/")[2] ?? "dashboard";
      expect(key, `${file} must ask guardPage about itself`).toBe(
        slug.toUpperCase().replaceAll("-", "_"),
      );
      return address;
    });
    expect(addresses.sort()).toEqual(Object.keys(PAGES).sort());
  });

  it("has a check in every route", () => {
    for (const file of files("src/app/api", "route.ts")) {
      const text = readFileSync(`src/app/api/${file}`, "utf8");
      if (file.startsWith("auth/")) continue;
      const doors = text.match(/export async function (GET|POST|PUT|PATCH|DELETE)/g)!;
      expect(text.match(/await refusal\(/g)?.length ?? 0, file).toBeGreaterThanOrEqual(
        doors.length,
      );
    }
  });
});

describe("pages", () => {
  const outcome = (page: Page) =>
    guardPage(page).then(
      () => "opens",
      (error: Error) => error.message,
    );

  it.each(ROLES)("open for a %s only where the role reaches", async (role) => {
    as(role);
    for (const page of Object.keys(PAGES) as Page[]) {
      const allowed = opens((await visitor()).account, page);
      expect(await outcome(page), page).toBe(allowed ? "opens" : "went to /dashboard/markets");
    }
  });

  it("give each role what its description says", () => {
    const count = (role: Role) =>
      Object.keys(PAGES).filter((page) => opens({ id: "", name: "", email: "", role }, page))
        .length;
    expect([count("admin"), count("member"), count("viewer")]).toEqual([17, 16, 5]);
    expect(opens(null, "/dashboard/not-listed")).toBe(false);
  });

  it.each([
    ["no cookie", ""],
    ["a made-up cookie", "better-auth.session_token=abc.def"],
  ])("send you to sign in with %s", async (_, sent) => {
    cookie = sent;
    expect(await outcome("/dashboard/news")).toBe("went to /login?next=%2Fdashboard%2Fnews");
  });

  it("refuse a real session whose signature was changed", async () => {
    cookie = cookies.admin.replace(/.(?=;|$)/, "").slice(0, -6);
    expect((await visitor()).state).toBe("out");
  });

  it("refuse a session past its end", async () => {
    const { cookie: later } = await signIn("viewer@example.com");
    cookie = later;
    expect((await visitor()).state).toBe("in");
    await db.query(
      `update session set "expiresAt" = now() - interval '1 minute' where token = $1`,
      [decodeURIComponent(later.split("=")[1]).split(".")[0]],
    );
    expect((await visitor()).state).toBe("out");
  });
});

describe("routes", () => {
  const get = (address: string) =>
    new Request(`${SITE}${address}`, { headers: { host: "localhost:3000" } });
  const chart = () => prices(get("/api/prices?symbol=QQQ&range=1d"));

  it("refuse visitors who aren't signed in", async () => {
    vi.stubEnv("REAL_PRICES", "on");
    const answers = [
      await chart(),
      await live(get("/api/prices/live")),
      await portfolio(get("/api/portfolio?address=x") as NextRequest),
    ];
    expect(answers.map(({ status }) => status)).toEqual([401, 401, 401]);
  });

  it("keep real prices and the owner's AI key for admins", async () => {
    vi.stubEnv("REAL_PRICES", "on");
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    const engine = vi.fn(async () => Response.json({ problem: "SYNTHETIC" }, { status: 503 }));
    vi.stubGlobal("fetch", engine);
    for (const role of ["member", "viewer"] as const) {
      as(role);
      expect((await chart()).status).toBe(200);
      expect((await live(get("/api/prices/live"))).status).toBe(403);
      expect(await (await aiReady(get("/"))).json()).toEqual({ ready: "elsewhere" });
      const reading = new Request(SITE, {
        method: "POST",
        headers: { host: "localhost:3000", origin: SITE },
      });
      expect((await readFigures(reading)).status).toBe(403);
    }
    expect(engine).not.toHaveBeenCalled();
    as("admin");
    expect((await chart()).status).toBe(503);
    expect(engine).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe("signing in", () => {
  it("hides the session from the page's code, for a week", async () => {
    const { set } = await signIn("viewer@example.com");
    const session = set.find((each) => each.includes("session_token"))!;
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).toMatch(/Max-Age=604800/);
  });

  it("says the same for a wrong password and an unknown email", async () => {
    const wrong = await signIn("viewer@example.com", "wrong-made-up-password");
    const unknown = await signIn("nobody@example.com");
    expect(wrong.answer.status).toBe(401);
    expect(unknown.answer.status).toBe(401);
    expect(await wrong.answer.json()).toEqual(await unknown.answer.json());
  });

  it("stops guessing after five tries in a minute, even with the right password", async () => {
    const from = { "x-forwarded-for": "10.9.9.9" };
    for (let tries = 0; tries < 5; tries++) {
      expect((await signIn("viewer@example.com", "wrong-made-up", from)).answer.status).toBe(401);
    }
    expect((await signIn("viewer@example.com", PASSWORD, from)).answer.status).toBe(429);
  });

  it("refuses another site's page", async () => {
    const { answer } = await signIn("viewer@example.com", PASSWORD, {
      origin: "https://elsewhere.example",
      cookie: cookies.viewer,
    });
    expect(answer.status).toBe(403);
  });

  it("ends the session for good when you sign out", async () => {
    ({ cookie } = await signIn("viewer@example.com"));
    expect((await visitor()).state).toBe("in");
    expect((await ask("sign-out")).status).toBe(200);
    expect((await visitor()).state).toBe("out");
  });

  it("keeps passwords scrambled", async () => {
    const { rows } = await db.query("select password from account");
    expect(rows.length).toBeGreaterThan(2);
    for (const { password } of rows) expect(password).not.toContain(PASSWORD);
  });
});

describe("managing accounts", () => {
  const role = async (id: string) =>
    (await db.query(`select role from "user" where id = $1`, [id])).rows[0]?.role;

  it("has no way to sign up, or into the parts the app doesn't use", async () => {
    as("admin");
    for (const door of [
      "sign-up/email",
      "admin/impersonate-user",
      "admin/update-user",
      "admin/list-users",
      "update-user",
      "admin/set-role/",
      "ok",
    ]) {
      expect((await ask(door, { userId: ids.viewer })).status, door).toBe(404);
    }
  });

  it.each(["member", "viewer", null] as const)("refuses a %s", async (who) => {
    if (who) as(who);
    const userId = ids.admin;
    const tries: [string, object][] = [
      ["create-user", { email: "x@example.com", name: "X", password: PASSWORD, role: "admin" }],
      ["set-role", { userId: who ? ids[who] : userId, role: "admin" }],
      ["set-role", { userId, role: "viewer" }],
      ["set-user-password", { userId, newPassword: PASSWORD }],
      ["ban-user", { userId }],
      ["remove-user", { userId }],
    ];
    for (const [doing, body] of tries) {
      const { status } = await ask(`admin/${doing}`, body);
      expect([400, 401, 403], doing).toContain(status);
    }
    await expect(listAccounts()).rejects.toThrow();
    expect(await role(ids.admin)).toBe("admin");
    if (who) expect(await role(ids[who])).toBe(who);
    expect((await db.query(`select 1 from "user" where email = 'x@example.com'`)).rowCount).toBe(0);
  });

  it("won't let an admin lock themselves out", async () => {
    as("admin");
    const own = ids.admin;
    for (const [doing, body] of [
      ["set-role", { userId: own, role: "viewer" }],
      // Better Auth turns a list of one into its only item
      ["set-role", { userId: [own], role: "viewer" }],
      ["ban-user", { userId: own }],
      ["remove-user", { userId: own }],
      ["set-user-password", { userId: own, newPassword: "another-made-up-one" }],
    ] as const) {
      expect((await ask(`admin/${doing}`, body)).status).toBe(400);
    }
    expect(await role(own)).toBe("admin");
  });

  it("refuses short passwords and roles that don't exist", async () => {
    as("admin");
    const person = { email: "y@example.com", name: "Y", password: PASSWORD, role: "viewer" };
    for (const wrong of [
      { password: "short" },
      { password: undefined },
      { role: "owner" },
      { role: ["viewer", "admin"] },
      { role: undefined },
    ]) {
      expect((await ask("admin/create-user", { ...person, ...wrong })).status).toBe(400);
    }
    expect((await ask("admin/set-role", { userId: ids.viewer, role: "root" })).status).toBe(400);
  });

  it("applies a new role, a new password, a block and a removal straight away", async () => {
    const email = "changing@example.com";
    const userId = await addAccount(email, "viewer");
    const first = (await signIn(email)).cookie;
    const now = async (sent: string) => {
      cookie = sent;
      const { state, account } = await visitor();
      as("admin");
      return account?.role ?? state;
    };
    expect(await now(first)).toBe("viewer");
    await ask("admin/set-role", { userId, role: "member" });
    expect(await now(first)).toBe("member");

    const newPassword = "another-made-up-one";
    await ask("admin/set-user-password", { userId, newPassword });
    expect(await now(first)).toBe("out");
    expect((await signIn(email)).answer.status).toBe(401);

    const second = (await signIn(email, newPassword)).cookie;
    await ask("admin/ban-user", { userId });
    expect(await now(second)).toBe("out");
    expect((await signIn(email, newPassword)).answer.status).toBe(403);
    expect((await listAccounts()).find(({ id }) => id === userId)?.blocked).toBe(true);

    await ask("admin/unban-user", { userId });
    const third = (await signIn(email, newPassword)).cookie;
    expect(await now(third)).toBe("member");
    await ask("admin/remove-user", { userId });
    expect(await now(third)).toBe("out");
    expect((await signIn(email, newPassword)).answer.status).toBe(401);
  });

  it("changes your own password only with the current one, and signs out your other devices", async () => {
    const email = "own@example.com";
    await addAccount(email, "viewer");
    const other = (await signIn(email)).cookie;
    ({ cookie } = await signIn(email));
    const change = (currentPassword: string, newPassword: string) =>
      ask("change-password", { currentPassword, newPassword, revokeOtherSessions: true });
    expect((await change("wrong-made-up-one", "another-made-up-one")).status).toBe(400);
    expect((await change(PASSWORD, "short")).status).toBe(400);
    expect((await change(PASSWORD, "another-made-up-one")).status).toBe(200);
    cookie = other;
    expect((await visitor()).state).toBe("out");
    expect((await signIn(email, "another-made-up-one")).answer.status).toBe(200);
  });

  it("lists nothing secret", async () => {
    as("admin");
    const [first] = await listAccounts();
    expect(Object.keys(first).sort()).toEqual(
      ["added", "blocked", "email", "id", "name", "role"].sort(),
    );
  });
});

describe("the owner's command", () => {
  it("gets a locked-out admin back in", async () => {
    const email = "locked@example.com";
    const userId = await addAccount(email, "viewer");
    await ask("admin/ban-user", { userId });
    const made = setUp(email.toUpperCase(), "another-made-up-one", "another-made-up-one");
    expect(made.stdout).toContain("Done.");
    expect(made.stdout + made.stderr).not.toContain("another-made-up-one");
    ({ cookie } = await signIn(email, "another-made-up-one"));
    expect((await visitor()).account?.role).toBe("admin");
  });

  it("changes nothing when the passwords are short or don't match", () => {
    expect(setUp("new@example.com", "New", "short").status).toBe(1);
    expect(setUp("new@example.com", "New", PASSWORD, "different-made-up").status).toBe(1);
  });
});

describe("settings", () => {
  const settings = (SIGN_IN_DATABASE_URL?: string, SIGN_IN_SECRET?: string) =>
    signInSettings({ SIGN_IN_DATABASE_URL, SIGN_IN_SECRET }).state;

  it("leaves the app open only when neither is set", () => {
    expect(settings()).toBe("off");
    expect(settings("", " ")).toBe("off");
    expect(settings("postgresql://localhost/x")).toBe("broken");
    expect(settings(undefined, SECRET)).toBe("broken");
    expect(settings("postgresql://localhost/x", "short")).toBe("broken");
    expect(settings("mysql://localhost/x", SECRET)).toBe("broken");
    expect(settings("postgresql://localhost/x", SECRET)).toBe("on");
  });

  it("shuts every page when a setting is missing or the database is out of reach", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    as("admin");
    vi.stubEnv("SIGN_IN_SECRET", "");
    expect((await visitor()).state).toBe("broken");
    vi.stubEnv("SIGN_IN_SECRET", SECRET);
    vi.stubEnv("SIGN_IN_DATABASE_URL", "postgresql://trade@127.0.0.1:1/none");
    expect((await visitor()).state).toBe("broken");
    await expect(guardPage("/dashboard/markets")).rejects.toThrow("went to /login");
    expect((await prices(new Request(`${SITE}/api/prices?symbol=QQQ&range=1d`))).status).toBe(503);
    vi.restoreAllMocks();
  });

  it("always checks a hosted database's certificate, whatever its address asks for", () => {
    const hosted = databaseSettings("postgresql://a:b@db.example.com/x?sslmode=disable&host=other");
    expect(hosted.ssl).toEqual({ rejectUnauthorized: true });
    expect(hosted.connectionString).toBe("postgresql://a:b@db.example.com/x");
    expect(databaseSettings("postgresql://a:b@localhost/x").ssl).toBe(false);
  });
});
