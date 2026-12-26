// @vitest-environment node
// SYNTHETIC: every monitor, name and email address here is made up
import { POST as signInRoute } from "@/app/api/auth/[...path]/route";
import { DELETE, GET, POST } from "@/app/api/monitors/route";
import type { Monitor } from "@/features/signals/lib/monitors";
import { NOTHING, type Order } from "@/features/signals/lib/saved";
import { makeTables, SECRET, testDatabase } from "@/server/accounts/__tests__/test-database";
import { Client } from "pg";

const HOST = "site.example.com";
const SITE = `https://${HOST}`;
const PASSWORD = "made-up-password";
let cookie = "";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: HOST, cookie }) }));

let database: Awaited<ReturnType<typeof testDatabase>>;
let db: Client;
const cookies: Record<string, string> = {};
const monitor: Monitor = {
  id: crypto.randomUUID(),
  symbol: "SPY",
  rule: { kind: "price", way: "above", price: 123.45 },
  warn: true,
  hourly: false,
  on: true,
  mutedUntil: null,
};

const read = async () => {
  const answer = await GET();
  return { status: answer.status, content: await answer.json() };
};
const send = async (order: unknown, origin = SITE) => {
  const answer = await POST(
    new Request(`${SITE}/api/monitors`, {
      method: "POST",
      headers: { host: HOST, origin },
      body: JSON.stringify(order),
    }),
  );
  return { status: answer.status, content: await answer.json() };
};
const clear = (origin = SITE) =>
  DELETE(
    new Request(`${SITE}/api/monitors`, { method: "DELETE", headers: { host: HOST, origin } }),
  );
const save: Order = { do: "save", monitor };

beforeAll(async () => {
  database = await testDatabase();
  const auth = await makeTables(database.database);
  const { internalAdapter, password } = await auth.$context;
  vi.stubEnv("SIGN_IN_DATABASE_URL", database.database);
  vi.stubEnv("SIGN_IN_SECRET", SECRET);
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", HOST);
  const people = { admin: "admin", second: "admin", member: "member", viewer: "viewer" };
  let callers = 0;
  for (const [name, role] of Object.entries(people)) {
    const email = `${name}@example.com`;
    const { id } = await internalAdapter.createUser({ email, name, role }, { method: "admin" });
    await internalAdapter.linkAccount({
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await password.hash(PASSWORD),
    });
    const answer = await signInRoute(
      new Request(`${SITE}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: HOST,
          "x-forwarded-host": HOST,
          origin: SITE,
          "x-vercel-forwarded-for": `10.0.0.${++callers}`,
        },
        body: JSON.stringify({ email, password: PASSWORD }),
      }),
    );
    expect(answer.status).toBe(200);
    cookies[name] = answer.headers
      .getSetCookie()
      .map((each) => each.split(";")[0])
      .join("; ");
  }
  db = new Client({ connectionString: database.database });
  await db.connect();
}, 60_000);
afterAll(async () => {
  await db?.end();
  await database?.remove();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  cookie = cookies.admin;
  await db.query("drop table if exists monitor");
});

it("starts with none, then keeps what's saved", async () => {
  expect(await read()).toEqual({ status: 200, content: NOTHING });
  const saved = { status: 200, content: { ...NOTHING, monitors: [monitor] } };
  expect(await send(save)).toEqual(saved);
  expect(await read()).toEqual(saved);
});

it("keeps each admin's own apart", async () => {
  await send(save);
  cookie = cookies.second;
  expect((await read()).content.monitors).toEqual([]);
  await send({ do: "remove", id: monitor.id });
  cookie = cookies.admin;
  expect((await read()).content.monitors).toHaveLength(1);
});

it("encrypts what's in the table", async () => {
  await send(save);
  const [{ saved }] = (await db.query("select saved from monitor")).rows;
  for (const text of [saved, Buffer.from(saved, "base64").toString("latin1")]) {
    expect(text).not.toMatch(/SPY|123\.45|monitors/);
  }
});

it("never writes over what it can't open", async () => {
  await send(save);
  // One account's row given to another doesn't open either
  await db.query(`insert into monitor (user_id, saved)
    select id, (select saved from monitor) from "user" where email = 'second@example.com'`);
  const before = (await db.query("select * from monitor order by user_id")).rows;
  cookie = cookies.second;
  expect((await read()).status).toBe(409);
  expect(await send({ do: "save", monitor: { ...monitor, symbol: "QQQ" } })).toEqual({
    status: 409,
    content: { problem: "Your saved monitors can’t be opened." },
  });
  expect((await db.query("select * from monitor order by user_id")).rows).toEqual(before);
  // Starting again is asked for, and only removes their own
  expect((await clear("https://elsewhere.example.com")).status).toBe(403);
  expect((await clear()).status).toBe(200);
  expect(await read()).toEqual({ status: 200, content: NOTHING });
  cookie = cookies.admin;
  expect((await read()).content.monitors).toHaveLength(1);
});

it("loses nothing when two devices save at once", async () => {
  const ids = Array.from({ length: 6 }, () => crypto.randomUUID());
  await Promise.all(ids.map((id) => send({ do: "save", monitor: { ...monitor, id } })));
  const { content } = await read();
  expect(content.monitors.map(({ id }: Monitor) => id).sort()).toEqual(ids.sort());
});

it.each([
  ["member", 403],
  ["viewer", 403],
  ["nobody", 401],
])("refuses a %s", async (who, status) => {
  cookie = cookies[who] ?? "";
  expect((await read()).status).toBe(status);
  expect((await send(save)).status).toBe(status);
  expect((await clear()).status).toBe(status);
});

it("refuses another site, and what it can't read", async () => {
  expect((await send(save, "https://elsewhere.example.com")).status).toBe(403);
  expect((await send({ do: "buy", monitor })).status).toBe(400);
  expect((await send({ do: "save", monitor: { ...monitor, symbol: "not a share" } })).status).toBe(
    400,
  );
  expect((await read()).content).toEqual(NOTHING);
});
