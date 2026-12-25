// Runs the app and the engine together on this computer, with real prices switched on.
// It works the same on Windows, Mac and Linux: `npm run local`, and Ctrl and C to stop.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const engine = path.join(web, "..", "engine");
const settings = path.join(web, "..", ".env");

const env = { ...process.env, ENGINE_PORT: process.env.ENGINE_PORT || "8765", REAL_PRICES: "on" };
const withSettings = existsSync(settings) ? ["--env-file", settings] : [];

const next = (...words) => ["node_modules/next/dist/bin/next", ...words];
const app = { cwd: web, env, stdio: "inherit" };

// The app itself only gets its own settings: reading figures with AI, and sign-in. It never gets the
// engine's keys
const saved = existsSync(settings) ? parseEnv(readFileSync(settings, "utf8")) : {};
const its = ["ANTHROPIC_API_KEY", "AI_MODEL", "SIGN_IN_DATABASE_URL", "SIGN_IN_SECRET"];
const forApp = Object.fromEntries(its.map((name) => [name, saved[name] ?? ""]));
const withOwn = { ...app, env: { ...env, ...forApp } };

const built = spawnSync(process.execPath, next("build"), app);
if (built.status !== 0) process.exit(built.status ?? 1);

const running = [
  spawn("uv", ["run", "--locked", ...withSettings, "python", "-m", "trade_engine", "serve"], {
    ...app,
    cwd: engine,
  }),
  // 127.0.0.1 keeps the app off the home network. Next.js would otherwise answer every device on it.
  spawn(process.execPath, next("start", "-H", "127.0.0.1"), withOwn),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const each of running) each.kill();
  process.exitCode = code;
}

running[0].on("error", () => {
  console.error("Can't start the engine. Install uv first: https://docs.astral.sh/uv/");
});
// If either one ends, the other isn't much use alone.
for (const each of running) each.on("close", (code) => stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
