// SYNTHETIC: every address and amount here is made up
import { DELETE, GET, POST } from "@/app/api/wallets/route";

const ADDRESS = `0x${"a".repeat(40)}`;
const EMPTY = { ready: true, wallets: [], holdings: null };
const engine = vi.fn<typeof fetch>();

beforeEach(() => {
  engine.mockReset().mockImplementation(async () => Response.json(EMPTY));
  vi.stubGlobal("fetch", engine);
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("ENGINE_PORT", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ask = (method = "GET", content?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/wallets", {
    method,
    headers: { host: "localhost:3000", origin: "http://localhost:3000", ...headers },
    body: content === undefined ? undefined : JSON.stringify(content),
  });

it("reads, adds and removes on the owner's computer", async () => {
  const read = await GET(ask());
  expect(await read.json()).toEqual(EMPTY);
  expect(read.headers.get("cache-control")).toBe("no-store");
  await POST(ask("POST", { name: "Main", address: ADDRESS, extra: 1 }));
  await DELETE(ask("DELETE", { address: ADDRESS }));
  const sent = engine.mock.calls.map(([url, init]) => [url, init?.method, init?.body]);
  const url = "http://127.0.0.1:8765/wallets";
  expect(sent).toEqual([
    [url, undefined, undefined],
    [url, "POST", JSON.stringify({ name: "Main", address: ADDRESS })],
    [url, "DELETE", JSON.stringify({ address: ADDRESS })],
  ]);
});

it.each<[string, () => void, Record<string, string>]>([
  ["the setting is missing", () => vi.stubEnv("REAL_PRICES", undefined), {}],
  ["it runs on Vercel", () => vi.stubEnv("VERCEL", "1"), {}],
  ["it's opened from another device", () => {}, { host: "192.168.1.5:3000" }],
])("never passes an address on when %s", async (_, change, headers) => {
  change();
  const from = headers.host ? { ...headers, origin: `http://${headers.host}` } : {};
  for (const answer of [
    await GET(ask("GET", undefined, from)),
    await POST(ask("POST", { name: "", address: ADDRESS }, from)),
    await DELETE(ask("DELETE", { address: ADDRESS }, from)),
  ]) {
    expect(answer.status).toBe(403);
  }
  expect(engine).not.toHaveBeenCalled();
});

it("refuses a change from another site, or one it can't read", async () => {
  const theirs = { origin: "https://example.com" };
  expect((await POST(ask("POST", { name: "", address: ADDRESS }, theirs))).status).toBe(403);
  expect((await POST(ask("POST", { address: 1 }))).status).toBe(400);
  expect(engine).not.toHaveBeenCalled();
});

it("passes on the engine's reason, and says when it isn't running", async () => {
  engine.mockResolvedValueOnce(Response.json({ problem: "Not an address." }, { status: 400 }));
  const refused = await POST(ask("POST", { name: "", address: "x" }));
  expect([refused.status, await refused.json()]).toEqual([400, { problem: "Not an address." }]);
  engine.mockRejectedValueOnce(new TypeError("fetch failed"));
  const away = await GET(ask());
  expect(away.status).toBe(503);
  expect((await away.json()).problem).toMatch(/engine isn’t answering/);
});
