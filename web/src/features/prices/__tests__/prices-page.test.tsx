// SYNTHETIC: every price here is made up
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PricesPage } from "../components/prices-page";
import { type PriceSymbol, type Range } from "../lib/chart-data";
import { samplePrices } from "../lib/sample-prices";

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

beforeEach(() => {
  source = null;
  problem = null;
  FakeEventSource.opened = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", async (url: string) => {
    if (problem) return Response.json({ problem }, { status: 503 });
    const asked = new URL(url, "http://localhost").searchParams;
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
  await userEvent.click(screen.getByRole("radio", { name: "1Y" }));
  await waitFor(() => expect(chart).toHaveAttribute("aria-valuemax", "251"));
  act(() => chart.focus());
  await userEvent.keyboard("{ArrowLeft}");
  expect(chart).toHaveAttribute("aria-valuetext", expect.stringContaining("6 Jan 2026, $"));
  await userEvent.keyboard("{End}");
  expect(chart).toHaveAttribute("aria-valuetext", expect.stringContaining("7 Jan 2026, $"));
});
