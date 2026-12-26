// SYNTHETIC: every monitor here is made up
import type { Monitor } from "../lib/monitors";
import { apply, FULL, lastAlert, NOTHING, type Report, type Saved } from "../lib/saved";

const NOW = Date.UTC(2026, 0, 8, 15) / 1000;
const made = (more: Partial<Monitor> = {}): Monitor => ({
  id: crypto.randomUUID(),
  symbol: "QQQ",
  rule: { kind: "price", way: "above", price: 100 },
  warn: false,
  hourly: false,
  on: true,
  mutedUntil: null,
  ...more,
});
const one = made();
const having = (...monitors: Monitor[]): Saved => ({ ...NOTHING, monitors });
const done = (saved: Saved, order: Parameters<typeof apply>[1], now = NOW) => {
  const next = apply(saved, order, now);
  if (typeof next === "string") throw new Error(next);
  return next;
};
const report = (saved: Saved, changes: Omit<Report, "id">[], now = NOW) =>
  done(saved, { do: "report", changes: changes.map((each) => ({ id: one.id, ...each })) }, now);

it("adds, changes and removes a monitor", () => {
  const added = done(NOTHING, { do: "save", monitor: one });
  const changed = done(added, { do: "save", monitor: { ...one, hourly: true } });
  expect(changed.monitors).toEqual([{ ...one, hourly: true }]);
  expect(done(changed, { do: "remove", id: one.id }).monitors).toEqual([]);
});

it("holds up to 50", () => {
  const full = having(...Array.from({ length: 50 }, () => made()));
  expect(apply(full, { do: "save", monitor: one }, NOW)).toBe(FULL);
  // One that's already there can still be changed
  done(full, { do: "save", monitor: { ...full.monitors[0], on: false } });
});

it("starts afresh when it watches for something else or is turned back on", () => {
  const saved = { ...having(one), standings: { [one.id]: { phase: "alert" as const, at: NOW } } };
  const after = (monitor: Monitor, from = saved) =>
    done(from, { do: "save", monitor }).standings[one.id];
  expect(after({ ...one, warn: true })).toBeDefined();
  expect(after({ ...one, symbol: "SPY" })).toBeUndefined();
  expect(after(one, { ...saved, monitors: [{ ...one, on: false }] })).toBeUndefined();
});

it("mutes only the ones asked for", () => {
  const other = made();
  const until = (NOW + 60) * 1000;
  const { monitors } = done(having(one, other), { do: "mute", ids: [one.id], until });
  expect(monitors.map(({ mutedUntil }) => mutedUntil)).toEqual([until, null]);
});

it("writes down an alert once when two devices see it", () => {
  const first = report(having(one), [{ phase: "alert", at: NOW - 10, said: "alert" }]);
  const second = report(first, [{ phase: "alert", at: NOW - 7, said: "alert" }]);
  expect(second.events).toEqual([
    { id: one.id, at: NOW - 10, said: "alert", text: "QQQ rises above $100.00" },
  ]);
  expect(lastAlert(second, one.id)).toBe(NOW - 10);
  // Going back, then over it again, is a second alert
  const third = report(second, [
    { phase: "ok", at: NOW - 5, said: "ok" },
    { phase: "alert", at: NOW, said: "alert" },
  ]);
  expect(third.events.map(({ said }) => said)).toEqual(["alert", "ok", "alert"]);
});

it("ignores a time that can't be right, and a monitor that's gone", () => {
  const alert = { phase: "alert" as const, said: "alert" as const };
  const none = report(having(one), [
    { ...alert, at: NOW + 3600 },
    { ...alert, at: NOW - 2 * 86_400 },
  ]);
  expect(none.events).toEqual([]);
  expect(report(NOTHING, [{ ...alert, at: NOW }])).toEqual(NOTHING);
});

it("says once that prices stopped, and once that they came back", () => {
  const prices = (saved: Saved, said: "blocked" | "back", at: number) =>
    done(saved, { do: "report", changes: [], prices: { said, at } });
  let saved = prices(having(one), "back", NOW - 30);
  expect(saved.events).toEqual([]);
  saved = prices(saved, "blocked", NOW - 20);
  saved = prices(saved, "blocked", NOW - 15);
  saved = prices(saved, "back", NOW);
  expect(saved.events.map(({ said }) => said)).toEqual(["back", "blocked"]);
});

it("forgets what happened after 30 days", () => {
  const old = report(having(one), [{ phase: "alert", at: NOW, said: "alert" }]);
  const later = NOW + 31 * 86_400;
  expect(report(old, [{ phase: "ok", at: later, said: "ok" }], later).events).toHaveLength(1);
});
