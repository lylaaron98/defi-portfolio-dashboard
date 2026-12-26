/*
 * Small things kept for one account, encrypted before they reach the accounts database. The key comes
 * from SIGN_IN_SECRET, which isn't in the database, so a copy of a table alone opens nothing.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { databaseSettings } from "@/server/accounts/create-auth";
import { signInSettings } from "@/server/accounts/settings";
import { Pool } from "pg";

let made: { address: string; pool: Pool } | undefined;

function settings() {
  const found = signInSettings();
  if (found.state !== "on") throw new Error("Sign-in isn't set up.");
  return found;
}

export function accountsPool(): Pool {
  const { database } = settings();
  if (made?.address !== database) {
    void made?.pool.end();
    const pool = new Pool({ ...databaseSettings(database), max: 2 });
    // Without this, a dropped idle connection would stop the whole app
    pool.on("error", () => console.error("The accounts database dropped a connection."));
    made = { address: database, pool };
  }
  return made.pool;
}

/** True when nothing has been saved yet, because each table is made with its first row. */
export const noTable = (error: unknown) => (error as { code?: string }).code === "42P01";

/**
 * Each purpose has its own key. `label` says whose it is and what, and is checked on opening, so one
 * can't be swapped for another.
 */
export function lockFor(purpose: string) {
  const key = () => Buffer.from(hkdfSync("sha256", settings().secret, "", purpose, 32));
  return {
    lock(content: object, label: string) {
      const start = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key(), start).setAAD(Buffer.from(label));
      const body = Buffer.concat([cipher.update(JSON.stringify(content), "utf8"), cipher.final()]);
      return Buffer.concat([start, cipher.getAuthTag(), body]).toString("base64");
    },
    /** Null when it was locked with another secret, or for something else. */
    unlock(text: string, label: string): unknown {
      try {
        const bytes = Buffer.from(text, "base64");
        const opened = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12), {
          authTagLength: 16,
        })
          .setAAD(Buffer.from(label))
          .setAuthTag(bytes.subarray(12, 28));
        return JSON.parse(
          Buffer.concat([opened.update(bytes.subarray(28)), opened.final()]).toString("utf8"),
        );
      } catch {
        return null;
      }
    },
  };
}
