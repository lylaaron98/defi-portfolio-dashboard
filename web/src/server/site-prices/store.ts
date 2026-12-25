/*
 * Each admin's own permission to read prices, encrypted before it reaches the database. The key comes
 * from SIGN_IN_SECRET, which isn't in the database, so a copy of the table alone opens nothing.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { databaseSettings } from "@/server/accounts/create-auth";
import { signInSettings } from "@/server/accounts/settings";
import { Pool } from "pg";

/** `pending` is a sign-in that has started. `saved` is one that was approved. */
type Column = "pending" | "saved";

let made: { address: string; pool: Pool } | undefined;

function settings() {
  const found = signInSettings();
  if (found.state !== "on") throw new Error("Sign-in isn't set up.");
  return found;
}

async function ask(order: string, values: unknown[] = []) {
  const { database } = settings();
  if (made?.address !== database) {
    void made?.pool.end();
    const pool = new Pool({ ...databaseSettings(database), max: 2 });
    // Without this, a dropped idle connection would stop the whole app
    pool.on("error", () => console.error("The accounts database dropped a connection."));
    made = { address: database, pool };
  }
  return made.pool.query(order, values);
}

const key = () => Buffer.from(hkdfSync("sha256", settings().secret, "", "price sign-in", 32));

/** The account and the column are checked too, so one can't be swapped for another. */
const label = (userId: string, column: Column) => Buffer.from(`${column} ${userId}`);

function lock(content: object, userId: string, column: Column) {
  const start = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), start).setAAD(label(userId, column));
  const body = Buffer.concat([cipher.update(JSON.stringify(content), "utf8"), cipher.final()]);
  return Buffer.concat([start, cipher.getAuthTag(), body]).toString("base64");
}

/** Null when it was locked with another secret, which means signing in again. */
function unlock(text: string, userId: string, column: Column): unknown {
  try {
    const bytes = Buffer.from(text, "base64");
    const opened = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12), {
      authTagLength: 16,
    })
      .setAAD(label(userId, column))
      .setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([opened.update(bytes.subarray(28)), opened.final()]).toString("utf8"),
    );
  } catch {
    return null;
  }
}

const noTable = (error: unknown) => (error as { code?: string }).code === "42P01";

export async function read(userId: string, column: Column): Promise<unknown> {
  try {
    const { rows } = await ask(`select ${column} from price_sign_in where user_id = $1`, [userId]);
    return rows[0]?.[column] ? unlock(rows[0][column], userId, column) : null;
  } catch (error) {
    if (noTable(error)) return null;
    throw error;
  }
}

/** Remembers a sign-in that has started. An earlier approval stays until this one is finished. */
export async function savePending(userId: string, content: object) {
  // Made here, so that the first sign-in works from a phone with no command to run
  await ask(`create table if not exists price_sign_in (
    user_id text primary key references "user" (id) on delete cascade,
    pending text,
    saved text
  )`);
  await ask(
    `insert into price_sign_in (user_id, pending) values ($1, $2)
     on conflict (user_id) do update set pending = excluded.pending`,
    [userId, lock(content, userId, "pending")],
  );
}

export async function saveApproval(userId: string, content: object) {
  await ask("update price_sign_in set saved = $2, pending = null where user_id = $1", [
    userId,
    lock(content, userId, "saved"),
  ]);
}

/** Keeps a renewed approval, unless it was removed or replaced in the meantime. */
export async function renewApproval(userId: string, before: { id: string }, content: object) {
  const now = (await read(userId, "saved")) as { id?: string } | null;
  if (now?.id !== before.id) return;
  await ask("update price_sign_in set saved = $2 where user_id = $1 and saved is not null", [
    userId,
    lock(content, userId, "saved"),
  ]);
}

export async function forgetPending(userId: string) {
  await ask("update price_sign_in set pending = null where user_id = $1", [userId]);
}

export async function forget(userId: string) {
  try {
    await ask("delete from price_sign_in where user_id = $1", [userId]);
  } catch (error) {
    if (!noTable(error)) throw error;
  }
}
