/*
 * Each admin's monitors, encrypted in the accounts database. They say what someone follows and at what
 * price, so a copy of the table alone shows nothing. No price is ever kept with them.
 */
import {
  apply,
  NOTHING,
  type Order,
  type Saved,
  savedSchema,
  UNREADABLE,
} from "@/features/signals/lib/saved";
import { accountsPool, lockFor, noTable } from "@/server/encrypted";

const { lock, unlock } = lockFor("monitors");
const label = (userId: string) => `monitors ${userId}`;

export class MonitorProblem extends Error {}

/** What can't be opened is never taken for nothing, or the next change would write over it. */
function open(text: string | undefined, userId: string): Saved {
  if (text === undefined) return NOTHING;
  const found = savedSchema.safeParse(unlock(text, label(userId)));
  if (!found.success) throw new MonitorProblem(UNREADABLE);
  return found.data;
}

export async function readMonitors(userId: string): Promise<Saved> {
  try {
    const { rows } = await accountsPool().query("select saved from monitor where user_id = $1", [
      userId,
    ]);
    return open(rows[0]?.saved, userId);
  } catch (error) {
    if (noTable(error)) return NOTHING;
    throw error;
  }
}

/** Removes everything, for someone whose monitors can't be opened any more. */
export async function clearMonitors(userId: string): Promise<Saved> {
  try {
    await accountsPool().query("delete from monitor where user_id = $1", [userId]);
  } catch (error) {
    if (!noTable(error)) throw error;
  }
  return NOTHING;
}

/** Makes one change at a time, so two devices can't write over each other. */
export async function changeMonitors(userId: string, order: Order): Promise<Saved> {
  // Made here, so there's no command to run first
  await accountsPool().query(`create table if not exists monitor (
    user_id text primary key references "user" (id) on delete cascade,
    saved text not null
  )`);
  const client = await accountsPool().connect();
  try {
    await client.query("begin");
    // Also covers the first one, when there's no row to hold yet
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [label(userId)]);
    const { rows } = await client.query("select saved from monitor where user_id = $1", [userId]);
    const next = apply(open(rows[0]?.saved, userId), order, Date.now() / 1000);
    if (typeof next === "string") throw new MonitorProblem(next);
    await client.query(
      `insert into monitor (user_id, saved) values ($1, $2)
       on conflict (user_id) do update set saved = excluded.saved`,
      [userId, lock(next, label(userId))],
    );
    await client.query("commit");
    return next;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
