// SYNTHETIC: every price here is made up
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PriceTicker } from "../components/price-ticker";
import { samplePrices } from "../lib/sample-prices";
import { keep } from "../lib/own-list";
import { stopped } from "../lib/ticker";

// 8 January 2026, 10:00 in New York
const NOW = Date.UTC(2026, 0, 8, 15) / 1000;
let wide: boolean;
let asked: string[];
let quotes: () => Response;
let chart: () => Response;

const answer = (last: number) => () =>
  Response.json({
    quotes: asked
      .at(-1)!
      .split(",")
      .map((symbol) => ({
        symbol,
        last: symbol === "TSLA" ? null : last,
        lastAt: NOW,
        bid: null,
        ask: null,
        before: 100,
      })),
  });

beforeEach(() => {
  wide = true;
  asked = [];
  quotes = answer(105);
  chart = () => Response.json(samplePrices("QQQ", "1d"));
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW * 1000 });
  vi.spyOn(window, "matchMedia").mockImplementation(
    (media) =>
      ({
        matches: wide && media.includes("min-width"),
        media,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  vi.stubGlobal("fetch", async (url: string) => {
    if (!url.startsWith("/api/prices/quotes")) return chart();
    asked.push(new URL(url, "http://localhost").searchParams.get("symbols")!);
    return quotes();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (connected: boolean) =>
  render(
    <MantineProvider>
      <PriceTicker connected={connected} />
    </MantineProvider>,
  );
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const list = () => screen.findByRole("list", { name: /^Prices/ });
const shown = async (symbol: string) =>
  within(await list())
    .getByText(symbol)
    .closest("li")!;

it("shows the funds, the person's own list and well-known companies, each once", async () => {
  keep({ symbol: "KO", name: "Made-up drinks" }, true);
  keep({ symbol: "AAPL", name: "Made-up Apple" }, true);
  show(true);
  expect(await shown("KO")).toHaveTextContent("KO$105.00+5.00%");
  expect(asked[0]).toBe("QQQ,SPY,BTC-USD,ETH-USD,KO,AAPL,MSFT,NVDA,AMZN,GOOGL,META,TSLA");
  // The source has no price for this one
  expect(within(await list()).queryByText("TSLA")).not.toBeInTheDocument();
  // The copies that keep it moving aren't read out
  expect(screen.getAllByRole("list")).toHaveLength(1);
});

it("marks each new price as a rise or a fall", async () => {
  show(true);
  expect((await within(await shown("QQQ")).findByText("$105.00")).dataset.went).toBeUndefined();
  quotes = answer(106);
  await pass(3.1);
  expect(within(await shown("QQQ")).getByText("$106.00").dataset.went).toBe("up");
  quotes = answer(99);
  await pass(3.1);
  expect(within(await shown("QQQ")).getByText("$99.00").dataset.went).toBe("down");
  expect(await shown("QQQ")).toHaveTextContent("-1.00%");
});

it("says Live only while something has just traded", async () => {
  show(true);
  expect(await screen.findByRole("button", { name: /^Live prices/ })).toBeInTheDocument();
  await pass(180);
  expect(screen.getByRole("button", { name: /^Latest prices/ })).toBeInTheDocument();
});

it("asks for nothing once stopped, and shows no old price when started again", async () => {
  show(true);
  await list();
  fireEvent.click(screen.getByRole("button", { name: /Stop the moving prices/ }));
  expect(stopped.current()).toBe(true);
  const before = asked.length;
  await pass(60);
  expect(asked).toHaveLength(before);
  quotes = () => new Promise<Response>(() => {}) as unknown as Response;
  fireEvent.click(screen.getByRole("button", { name: /Start the moving prices/ }));
  expect(asked).toHaveLength(before + 1);
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});

it("removes every price when the source fails, says why, and can try again", async () => {
  show(true);
  await list();
  quotes = () => Response.json({ problem: "Your sign-in has ended." }, { status: 503 });
  await pass(6.5);
  expect(screen.getByText("Your sign-in has ended.")).toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  quotes = answer(105);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await shown("QQQ")).toHaveTextContent("$105.00");
});

it("marks made-up prices as a sample and never asks for live ones", async () => {
  show(false);
  expect(await shown("SPY")).toHaveTextContent(/\$\d+\.\d\d/);
  expect(screen.getByRole("button", { name: /^Sample prices/ })).toBeInTheDocument();
  await pass(10);
  expect(asked).toEqual([]);
});

it("never shows samples in place of stored prices that can't be read", async () => {
  chart = () => Response.json({ problem: "The engine isn’t answering." }, { status: 503 });
  show(false);
  expect(await screen.findByText("The engine isn’t answering.")).toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});

it("asks for nothing on a narrow screen", async () => {
  wide = false;
  show(true);
  await pass(5);
  await waitFor(() => expect(asked).toEqual([]));
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
