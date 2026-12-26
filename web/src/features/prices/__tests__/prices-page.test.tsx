// SYNTHETIC: every price here is made up
import { drawing } from "@/test/chart-library";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PricesPage } from "../components/prices-page";
import { type PriceSymbol, type Range } from "../lib/chart-data";
import type { Base } from "../lib/candles";
import { sampleCandles, samplePrices } from "../lib/sample-prices";

vi.mock("lightweight-charts", async () => (await import("@/test/chart-library")).library);

class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  send(name: string, content: object) {
    act(() => {
      this.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(content) }));
    });
  }
}

let source: string | null;
let problem: string | null;
let candlesAsked: string[];

beforeEach(() => {
  source = null;
  problem = null;
  candlesAsked = [];
  FakeEventSource.opened = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", async (url: string) => {
    if (problem) return Response.json({ problem }, { status: 503 });
    const asked = new URL(url, "http://localhost").searchParams;
    if (url.startsWith("/api/prices/candles")) {
      candlesAsked.push(url.split("?")[1]);
      const symbol = asked.get("symbol") as PriceSymbol;
      const before = asked.get("before");
      const found = sampleCandles(symbol, asked.get("size") as Base, before ? +before : undefined);
      return Response.json({ ...found, source });
    }
    const chart = samplePrices(asked.get("symbol") as PriceSymbol, asked.get("range") as Range);
    return Response.json({ ...chart, source });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const open = async () => {
  renderWithProviders(
    <MantineProvider>
      <PricesPage />
    </MantineProvider>,
  );
  if (!problem) await screen.findByRole("slider", { name: "QQQ price" });
};

const card = (symbol: string) => screen.getByRole("button", { name: new RegExp(`^${symbol}`) });
// 8 January 2026, 10:00 in New York, the day after the stored prices end
const NOW = Date.UTC(2026, 0, 8, 15) / 1000;
const quote = { symbol: "QQQ", last: 123.45, lastAt: NOW, bid: 123.44, ask: 123.46 };

it("labels made-up prices, and never asks for live ones beside them", async () => {
  await open();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
  expect(screen.getByText(/Every price here is made up/)).toBeInTheDocument();
  expect(FakeEventSource.opened).toHaveLength(0);
});

it("says which source stored prices came from and when they end", async () => {
  source = "massive";
  await open();
  expect(screen.getByText(/from Massive, up to 7 Jan 2026/)).toBeInTheDocument();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(card("QQQ")).toHaveTextContent("7 Jan, 15:59");
});

it("shows a live price, then removes it when live prices stop", async () => {
  source = "massive";
  await open();
  const [stream] = FakeEventSource.opened;
  stream.send("quote", quote);
  await waitFor(() => expect(card("QQQ")).toHaveTextContent("$123.45"));
  expect(card("QQQ")).toHaveTextContent("Live, last trade 10:00");
  expect(card("QQQ")).toHaveTextContent("since 16:00 on 7 Jan");
  expect(screen.getByRole("status")).toHaveTextContent("Live");

  stream.send("stopped", { problem: "Another device took them." });
  expect(card("QQQ")).not.toHaveTextContent("$123.45");
  expect(card("QQQ")).toHaveTextContent("7 Jan, 15:59");
  expect(screen.getByRole("status")).toHaveTextContent("Live prices stopped");
  expect(screen.getByText("Another device took them.")).toBeInTheDocument();
  expect(stream.closed).toBe(true);
  expect(FakeEventSource.opened).toHaveLength(1);

  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(FakeEventSource.opened).toHaveLength(2);
});

it("removes live prices when nothing is heard", async () => {
  source = "massive";
  await open();
  vi.useFakeTimers();
  try {
    const [stream] = FakeEventSource.opened;
    stream.send("quote", quote);
    act(() => vi.advanceTimersByTime(200));
    expect(card("QQQ")).toHaveTextContent("$123.45");
    act(() => vi.advanceTimersByTime(10_000));
    stream.send("quiet", {});
    act(() => vi.advanceTimersByTime(10_000));
    expect(card("QQQ")).toHaveTextContent("$123.45");
    act(() => vi.advanceTimersByTime(10_000));
    expect(card("QQQ")).not.toHaveTextContent("$123.45");
    expect(screen.getByText("Live prices went quiet.")).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("explains a problem and shows no prices in its place", async () => {
  problem = "No QQQ prices are stored yet. Run `make download` first.";
  await open();
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Run make download first.");
  expect(within(alert).getByText("make download").tagName).toBe("CODE");
  expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
  expect(FakeEventSource.opened).toHaveLength(0);
});

it("changes the share and the range, and reads prices from the keyboard", async () => {
  await open();
  await userEvent.click(card("SPY"));
  const chart = await screen.findByRole("slider", { name: "SPY price" });
  await userEvent.click(screen.getByRole("radio", { name: "6M" }));
  await waitFor(() => expect(chart).toHaveAttribute("aria-valuemax", "503"));
  act(() => chart.focus());
  await userEvent.keyboard("{ArrowLeft}");
  expect(chart).toHaveAttribute("aria-valuetext", expect.stringContaining("6 Jan 2026, $"));
  await userEvent.keyboard("{End}");
  expect(chart).toHaveAttribute("aria-valuetext", expect.stringContaining("7 Jan 2026, $"));
});

it("draws the candle length that's picked, and marks no time range then", async () => {
  await open();
  const range = () => screen.getByRole("radio", { name: "1D", checked: true });
  expect(range()).toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: "2m" }));
  await waitFor(() => expect(screen.getByText(/Each candle covers 2 minutes/)).toBeInTheDocument());
  await waitFor(() => expect(drawing.prices[1].time - drawing.prices[0].time).toBe(120));
  for (const each of within(screen.getByRole("radiogroup", { name: "Time range" })).getAllByRole(
    "radio",
  )) {
    expect(each).not.toBeChecked();
  }
});

it("zooms with the buttons and the keyboard, keeping the latest candle in place", async () => {
  await open();
  await waitFor(() => expect(drawing.prices.length).toBeGreaterThan(0));
  await userEvent.click(screen.getByRole("radio", { name: "15m" }));
  await waitFor(() =>
    expect(screen.getByText(/Each candle covers 15 minutes/)).toBeInTheDocument(),
  );
  const width = () => drawing.shown.to - drawing.shown.from;
  drawing.shown = { from: 200, to: 261 };
  await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(drawing.shown.to).toBe(261);
  expect(width()).toBeCloseTo(61 / 1.5);
  act(() => screen.getByRole("slider", { name: "QQQ price" }).focus());
  await userEvent.keyboard("-");
  expect(width()).toBeCloseTo(61);
});

it("loads older prices when the chart nears its start, once at a time", async () => {
  await open();
  await waitFor(() => expect(drawing.prices.length).toBeGreaterThan(0));
  const chart = screen.getByRole("slider", { name: "QQQ price" });
  const count = Number(chart.getAttribute("aria-valuemax"));
  const [first] = sampleCandles("QQQ", "5").bars[0];
  act(() => {
    drawing.moved({ from: 5, to: 60 });
    drawing.moved({ from: 4, to: 59 });
  });
  await waitFor(() => expect(Number(chart.getAttribute("aria-valuemax"))).toBeGreaterThan(count));
  expect(candlesAsked.filter((each) => each.includes("before"))).toEqual([
    `symbol=QQQ&size=5&before=${first}`,
  ]);
});

it("fills the screen and leaves it again with Escape", async () => {
  await open();
  await userEvent.click(screen.getByRole("button", { name: "Full screen" }));
  expect(screen.getByRole("dialog", { name: "QQQ chart, full screen" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("credits the chart library, as its licence asks", async () => {
  await open();
  expect(screen.getByRole("link", { name: "TradingView" })).toHaveAttribute(
    "href",
    "https://www.tradingview.com/",
  );
});
