import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { getMigrations } from "better-auth/db/migration";
import { Client } from "pg";
import { createAuth } from "../create-auth";

/** SYNTHETIC: made up for these tests, and never used anywhere else. */
export const SECRET = "synthetic-secret-for-tests-only-0123456789";

/** Makes an empty database on this computer, never the hosted one, and gives back how to remove it. */
export async function testDatabase() {
  const file = path.join(__dirname, "../../../../../.env");
  const saved = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const { POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB } = { ...saved, ...process.env };
  if (!POSTGRES_USER || !POSTGRES_PASSWORD || !POSTGRES_DB) {
    throw new Error("These tests need the local database. Fill in .env, then run `make up`.");
  }
  const address = (name: string) => {
    const url = new URL(`postgresql://127.0.0.1:5432/${name}`);
    url.username = encodeURIComponent(POSTGRES_USER);
    url.password = encodeURIComponent(POSTGRES_PASSWORD);
    return url.href;
  };
  const name = `accounts_test_${process.pid}_${Date.now()}`;
  const run = async (order: string) => {
    const client = new Client({ connectionString: address(POSTGRES_DB) });
    await client.connect();
    await client.query(order);
    await client.end();
  };
  await run(`create database ${name}`);
  return {
    database: address(name),
    remove: () => run(`drop database ${name} with (force)`),
  };
}

export async function makeTables(database: string) {
  const auth = createAuth({ database, secret: SECRET });
  await (await getMigrations(auth.options)).runMigrations();
  return auth;
}
