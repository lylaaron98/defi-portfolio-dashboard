/* Each admin's own permission to read prices, encrypted before it reaches the database. */
import { accountsPool, lockFor, noTable } from "@/server/encrypted";

/** `pending` is a sign-in that has started. `saved` is one that was approved. */
type Column = "pending" | "saved";

const { lock: lockAs, unlock: unlockAs } = lockFor("price sign-in");
const label = (userId: string, column: Column) => `${column} ${userId}`;
const lock = (content: object, userId: string, column: Column) =>
  lockAs(content, label(userId, column));
/** Null when it was locked with another secret, which means signing in again. */
const unlock = (text: string, userId: string, column: Column) =>
  unlockAs(text, label(userId, column));

const ask = (order: string, values: unknown[] = []) => accountsPool().query(order, values);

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
