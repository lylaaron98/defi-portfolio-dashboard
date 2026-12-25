// @vitest-environment node
// SYNTHETIC: the key, the text and the answers here are made up. Nothing reaches Anthropic
import { GET, POST } from "@/app/api/read-figures/route";

const KEY = "not-a-real-key";
const ROW = {
  name: "TEST",
  place: "Coins",
  amount: "2",
  currency: "",
  price: "",
  paid: "",
  asOf: "",
  account: "",
  note: "",
};
const anthropic = vi.fn<typeof fetch>();
const reply = (content: object, more = {}) =>
  Response.json({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "test",
    content: [{ type: "text", text: JSON.stringify(content) }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
    ...more,
  });
const failed = (status: number) =>
  Response.json({ type: "error", error: { type: "x", message: KEY } }, { status });

const ask = (
  body: unknown = { kind: "holdings", text: "2 TEST" },
  headers: Record<string, string> = {},
) =>
  new Request("http://localhost:3000/api/read-figures", {
    method: "POST",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", ...headers },
    body: JSON.stringify(body),
  });
const look = () =>
  GET(new Request("http://localhost:3000/", { headers: { host: "localhost:3000" } }));

beforeEach(() => {
  anthropic.mockReset().mockImplementation(async () => reply({ rows: [ROW] }));
  vi.stubGlobal("fetch", anthropic);
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("ANTHROPIC_API_KEY", KEY);
  vi.stubEnv("ANTHROPIC_BASE_URL", undefined);
  vi.stubEnv("AI_MODEL", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("sends the text once and gives back the lines", async () => {
  const answer = await POST(ask());
  expect(await answer.json()).toEqual({ rows: [ROW] });
  expect(anthropic).toHaveBeenCalledTimes(1);
  const sent = JSON.parse(String(anthropic.mock.calls[0][1]!.body));
  expect(sent.model).toBe("claude-opus-5-6");
  expect(sent.output_config.format.type).toBe("json_schema");
});

it("uses the model named in the settings", async () => {
  vi.stubEnv("AI_MODEL", "another-model");
  await POST(ask());
  expect(JSON.parse(String(anthropic.mock.calls[0][1]!.body)).model).toBe("another-model");
});

it.each<[string, () => void, Record<string, string>?]>([
  ["it runs on Vercel", () => vi.stubEnv("VERCEL", "1")],
  ["real prices are off", () => vi.stubEnv("REAL_PRICES", undefined)],
  ["there's no key", () => vi.stubEnv("ANTHROPIC_API_KEY", "")],
  ["another site asks", () => {}, { origin: "https://example.com" }],
  ["nothing says who asks", () => {}, { origin: "" }],
  ["it's opened from another device", () => {}, { host: "192.168.1.5:3000" }],
])("never spends anything when %s", async (_, change, headers) => {
  change();
  expect((await POST(ask(undefined, headers))).status).toBe(403);
  expect(anthropic).not.toHaveBeenCalled();
});

it("says whether AI is ready, and nothing about the key", async () => {
  expect(await (await look()).json()).toEqual({ ready: "yes" });
  vi.stubEnv("ANTHROPIC_API_KEY", undefined);
  expect(await (await look()).json()).toEqual({ ready: "no key" });
  vi.stubEnv("VERCEL", "1");
  expect(await (await look()).json()).toEqual({ ready: "elsewhere" });
});

it("refuses text that's empty, too long or of no known kind", async () => {
  for (const body of [
    { kind: "holdings", text: " " },
    { kind: "holdings", text: "x".repeat(20_001) },
    { kind: "secrets", text: "x" },
    null,
  ]) {
    expect((await POST(ask(body))).status).toBe(400);
  }
  expect(anthropic).not.toHaveBeenCalled();
});

it.each<[string, () => Response, RegExp]>([
  ["the key is wrong", () => failed(401), /didn’t accept the key/],
  ["the model isn't there", () => failed(404), /can’t use the model/],
  ["the account can't pay", () => failed(400), /credit/],
  ["the answer was cut short", () => reply({}, { stop_reason: "max_tokens" }), /too much/],
  ["it refused", () => reply({}, { stop_reason: "refusal", content: [] }), /couldn’t turn/],
])("says so when %s, without showing the key", async (_, give, words) => {
  anthropic.mockImplementation(async () => give());
  const answer = await POST(ask());
  expect(answer.status).toBe(502);
  const text = await answer.text();
  expect(text).toMatch(words);
  expect(text).not.toContain(KEY);
});
