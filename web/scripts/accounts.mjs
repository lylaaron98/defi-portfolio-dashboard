// Prepares sign-in: makes its tables, then adds an admin or mends one who's locked out.
// It works the same on Windows, Mac and Linux: `npm run accounts`. Only the owner runs it.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const stop = (text) => {
  console.error(text);
  process.exit(1);
};
if (!process.features.typescript) stop("This needs Node.js 22.18 or later. Yours is older.");
// Node says it's new at running TypeScript, which is no use to whoever reads this
process.removeAllListeners("warning");

const { createAuth } = await import("../src/server/accounts/create-auth.ts");
const { signInSettings } = await import("../src/server/accounts/settings.ts");
const { SHORTEST_PASSWORD } = await import("../src/features/accounts/lib/password.ts");
const { getMigrations } = await import("better-auth/db/migration");

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", ".env");
const saved = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
const settings = signInSettings({ ...saved, ...process.env });

if (settings.state !== "on") {
  stop(
    `Sign-in isn't set up. Put both of these in .env, then run this again. See docs/sign-in.md.

SIGN_IN_DATABASE_URL='the address of your database, starting postgresql://'
SIGN_IN_SECRET='${randomBytes(32).toString("base64url")}'

That secret was made just now, so you can use it as it is. Don't share it.`,
  );
}

let hidden = false;
const screen = new Writable({
  write(text, _, done) {
    if (!hidden) process.stdout.write(text);
    done();
  },
});
const input = createInterface({
  input: process.stdin,
  output: screen,
  terminal: process.stdin.isTTY,
});
const lines = input[Symbol.asyncIterator]();
input.on("SIGINT", () => process.exit(1));

async function ask(question, secret = false) {
  process.stdout.write(question);
  hidden = secret;
  const { value, done } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write("\n");
  if (done) stop("Stopped. No account was changed.");
  return value;
}

const auth = createAuth(settings);
try {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  console.log("The accounts database is ready.");

  const { internalAdapter, password } = await auth.$context;
  const email = (await ask("Email of the admin: ")).trim().toLowerCase();
  const found = await internalAdapter.findUserByEmail(email);
  if (found)
    console.log("That account exists. This gives it a new password and makes it an admin.");
  const name = found?.user.name ?? (await ask("Name: ")).trim();
  if (!name) stop("The name is empty. No account was changed.");

  const chosen = await ask(
    `Password, at least ${SHORTEST_PASSWORD} characters. It won't show as you type: `,
    true,
  );
  if (chosen.length < SHORTEST_PASSWORD) stop("That's too short. No account was changed.");
  if ((await ask("The same password again: ", true)) !== chosen) {
    stop("Those don't match. No account was changed.");
  }

  const hash = await password.hash(chosen);
  const admin = { role: "admin", banned: false, banReason: null, banExpires: null };
  const { id } = found
    ? await internalAdapter.updateUser(found.user.id, admin)
    : await internalAdapter.createUser({ email, name, ...admin });
  if (await internalAdapter.findCredentialAccount(id)) {
    await internalAdapter.updatePassword(id, hash);
  } else {
    await internalAdapter.linkAccount({
      userId: id,
      accountId: id,
      providerId: "credential",
      password: hash,
    });
  }
  await internalAdapter.deleteUserSessions(id);
  console.log("Done. You can sign in as an admin now.");
  process.exit(0);
} catch (error) {
  // Only the short reason, because the longer one can hold the database's address
  stop(
    `That didn't work: ${error.code ?? error.message ?? "unknown reason"}. Check docs/sign-in.md.`,
  );
}
