// SYNTHETIC: every price here is made up
import { GET as getLive } from "@/app/api/prices/live/route";
import { GET as getCandles } from "@/app/api/prices/candles/route";
import { GET as getChart } from "@/app/api/prices/route";

const REAL = {
  source: "massive",
  minutes: 1,
  bars: [[1798016400, 100, 101, 99, 100.5]],
  closes: [{ day: "2026-12-22", price: 99 }],
};

const ask = (host = "localhost:3000", query = "symbol=QQQ&range=1d") =>
  new Request(`http://localhost:3000/api/prices?${query}`, { headers: { host } });

const engine = vi.fn<typeof fetch>();

beforeEach(() => {
  engine.mockReset().mockImplementation(async () => Response.json(REAL));
  vi.stubGlobal("fetch", engine);
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("ENGINE_PORT", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("who sees real prices", () => {
  it("shows them on the owner's computer, once switched on", async () => {
    for (const host of ["localhost:3000", "127.0.0.1:3000", "localhost"]) {
      expect(await (await getChart(ask(host))).json()).toEqual(REAL);
    }
    expect(engine.mock.calls[0][0]).toBe("http://127.0.0.1:8765/chart?symbol=QQQ&range=1d");
  });

  it.each<[string, () => void, string?]>([
    ["the setting is missing", () => vi.stubEnv("REAL_PRICES", undefined)],
    ["the setting is empty", () => vi.stubEnv("REAL_PRICES", "")],
    ["the setting is something else", () => vi.stubEnv("REAL_PRICES", "true")],
    ["it runs on Vercel, even if switched on", () => vi.stubEnv("VERCEL", "1")],
    ["it's opened from another device", () => {}, "192.168.1.5:3000"],
    ["another site points at this computer", () => {}, "localhost.example.com"],
  ])("gives samples and never asks the engine when %s", async (_, change, host) => {
    change();
    const chart = await (await getChart(ask(host))).json();
    expect(chart.source).toBeNull();
    expect((await getLive(ask(host))).status).toBe(404);
    expect(engine).not.toHaveBeenCalled();
  });
});

describe("when something goes wrong with real prices", () => {
  it("passes on the engine's reason", async () => {
    engine.mockResolvedValue(Response.json({ problem: "No tables yet." }, { status: 503 }));
    const answer = await getChart(ask());
    expect(answer.status).toBe(503);
    expect(await answer.json()).toEqual({ problem: "No tables yet." });
  });

  it.each([
    ["the engine isn't running", () => engine.mockRejectedValue(new TypeError("fetch failed"))],
    ["the engine's answer makes no sense", () => engine.mockResolvedValue(Response.json({}))],
  ])("says so when %s, and shows no samples", async (_, breakIt) => {
    breakIt();
    const answer = await getChart(ask());
    expect(answer.status).toBe(503);
    expect((await answer.json()).problem).toMatch(/engine isn’t answering/);
  });
});

it("refuses a chart that doesn't exist", async () => {
  expect((await getChart(ask("localhost", "symbol=ABC&range=1d"))).status).toBe(400);
  expect((await getChart(ask("localhost", "symbol=QQQ&range=9y"))).status).toBe(400);
});

it("keeps every price out of caches", async () => {
  engine.mockImplementation(async () => new Response("event: quiet\ndata: {}\n\n"));
  expect((await getLive(ask())).headers.get("cache-control")).toBe("no-store, no-transform");
  vi.stubEnv("REAL_PRICES", undefined);
  expect((await getChart(ask())).headers.get("cache-control")).toBe("no-store");
});

describe("candles", () => {
  const candles = (query: string, host?: string) => getCandles(ask(host, query));
  const FOUND = { source: "massive", minutes: 1, bars: REAL.bars, more: true };

  it("come from the engine on the owner's computer, from before the time asked for", async () => {
    engine.mockImplementation(async () => Response.json(FOUND));
    const answer = await candles("symbol=QQQ&size=1&before=1798016400");
    expect(await answer.json()).toEqual(FOUND);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(engine.mock.calls[0][0]).toBe(
      "http://127.0.0.1:8765/candles?symbol=QQQ&size=1&before=1798016400",
    );
  });

  it("are made up everywhere else", async () => {
    const answer = await candles("symbol=QQQ&size=5", "192.168.1.5:3000");
    expect(await answer.json()).toMatchObject({ source: null, minutes: 5, more: true });
    expect(engine).not.toHaveBeenCalled();
  });

  it.each(["symbol=ABC&size=1", "symbol=QQQ&size=2", "symbol=QQQ&size=1&before=soon"])(
    "are refused for %s",
    async (query) => {
      expect((await candles(query)).status).toBe(400);
      expect(engine).not.toHaveBeenCalled();
    },
  );
});
