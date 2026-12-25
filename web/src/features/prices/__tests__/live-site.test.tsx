// SYNTHETIC: every price and address here is made up
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { ConnectPanel } from "../components/connect-panel";
import { PricesPage } from "../components/prices-page";
import type { PriceSymbol, Range } from "../lib/chart-data";
import { samplePrices } from "../lib/sample-prices";

const show = (page: ReactNode) => renderWithProviders(<MantineProvider>{page}</MantineProvider>);
let source: string | null;
let quotes: () => Response;
let asked: number;
const sent = vi.fn<(method: string, body: unknown) => Response>();
let hidden = false;

// 8 January 2026, 10:00 in New York, the day after the stored prices end
const NOW = Date.UTC(2026, 0, 8, 15) / 1000;
const quote = (last: number) =>
  Response.json({
    quotes: [
      { symbol: "QQQ", last, lastAt: NOW, bid: last - 0.01, ask: last + 0.01 },
      { symbol: "SPY", last: 130, lastAt: NOW, bid: null, ask: null },
    ],
  });

beforeEach(() => {
  source = "moomoo";
  asked = 0;
  hidden = false;
  quotes = () => quote(123.45);
  sent.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/price-sign-in") {
      return sent(init!.method!, init?.body && JSON.parse(String(init.body)));
    }
    if (url === "/api/prices/quotes") {
      asked++;
      return quotes();
    }
    const query = new URL(url, "http://localhost").searchParams;
    const chart = samplePrices(query.get("symbol") as PriceSymbol, query.get("range") as Range);
    return Response.json({ ...chart, source, asked: source !== null });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const card = () => screen.getByRole("button", { name: /^QQQ/ });
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const look = (away: boolean) => {
  hidden = away;
  fireEvent(document, new Event("visibilitychange"));
};

describe("live prices on the live site", () => {
  it("asks every few seconds and shows the newest", async () => {
    show(<PricesPage />);
    await waitFor(() => expect(card()).toHaveTextContent("$123.45"));
    expect(card()).toHaveTextContent("Live, last trade 10:00");
    expect(card()).toHaveTextContent("Bid $123.44, ask $123.46");
    expect(screen.getByText(/from Moomoo/)).toBeInTheDocument();
    quotes = () => quote(124);
    await pass(3.1);
    await waitFor(() => expect(card()).toHaveTextContent("$124.00"));
  });

  it("stops asking while nobody is looking, then asks at once", async () => {
    show(<PricesPage />);
    await waitFor(() => expect(card()).toHaveTextContent("$123.45"));
    look(true);
    await pass(4);
    const before = asked;
    await pass(60);
    expect(asked).toBe(before);
    quotes = () => new Promise<Response>(() => {}) as unknown as Response;
    look(false);
    expect(asked).toBe(before + 1);
    expect(card()).not.toHaveTextContent("Live");
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for live prices");
  });

  it("asks less often once nothing has changed for five minutes", async () => {
    show(<PricesPage />);
    await waitFor(() => expect(card()).toHaveTextContent("$123.45"));
    await pass(330);
    const before = asked;
    await pass(60);
    expect(asked - before).toBeLessThanOrEqual(2);
    expect(asked).toBeGreaterThan(before);
  });

  it("removes every live price after two failures, and says why", async () => {
    show(<PricesPage />);
    await waitFor(() => expect(card()).toHaveTextContent("$123.45"));
    quotes = () => Response.json({ problem: "Your sign-in has ended." }, { status: 503 });
    await pass(3.1);
    expect(card()).toHaveTextContent("$123.45");
    await pass(3.1);
    expect(card()).not.toHaveTextContent("$123.45");
    expect(screen.getByText("Your sign-in has ended.")).toBeInTheDocument();
    const before = asked;
    await pass(60);
    expect(asked).toBe(before);
    quotes = () => quote(125);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(card()).toHaveTextContent("$125.00"));
  });

  it("offers to connect beside samples, and never asks for live prices then", async () => {
    source = null;
    show(<PricesPage connect="moomoo" />);
    const link = await screen.findByRole("link", { name: "Connect Moomoo" });
    expect(link).toHaveAttribute("href", "/dashboard/settings");
    expect(await screen.findByText("Sample data")).toBeInTheDocument();
    await pass(10);
    expect(asked).toBe(0);
  });
});

describe("connecting from Settings", () => {
  const panel = (since: number | null = null, outcome: "connected" | "wide" | null = null) =>
    show(<ConnectPanel connection={{ source: "moomoo", since }} order={1} outcome={outcome} />);
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });

  it("says what to tick, and what went wrong last time", () => {
    panel(null, "wide");
    expect(screen.getByText(/quote:read/)).toHaveTextContent("Leave trading unticked");
    expect(screen.getByRole("status")).toHaveTextContent("allowed more than reading prices");
  });

  it("finishes with a copied address", async () => {
    sent.mockReturnValueOnce(Response.json({ address: "https://approve.example/" }));
    sent.mockReturnValueOnce(Response.json({ done: true }));
    panel();
    await user.click(screen.getByRole("button", { name: /didn’t bring me back/ }));
    const link = await screen.findByRole("link", { name: /Open Moomoo’s page/ });
    expect(link).toHaveAttribute("href", "https://approve.example/");
    const address = "http://localhost:60355/callback?code=abc&state=def";
    await user.type(screen.getByRole("textbox", { name: /address you copied/ }), address);
    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByText(/Connected\. Markets now shows real prices/)).toBeVisible();
    expect(sent.mock.calls).toEqual([
      ["POST", { step: "start", way: "copy" }],
      ["POST", { step: "finish", address }],
    ]);
  });

  it("shows why it couldn't start", async () => {
    sent.mockReturnValue(Response.json({ problem: "Can’t reach moomoo." }, { status: 502 }));
    panel();
    await user.click(screen.getByRole("button", { name: "Connect Moomoo" }));
    expect(await screen.findByText("Can’t reach moomoo.")).toBeInTheDocument();
  });

  it("disconnects", async () => {
    sent.mockReturnValue(Response.json({ done: true }));
    panel(Date.UTC(2026, 0, 7));
    expect(screen.getByText(/has been connected since 7 January/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(await screen.findByText(/shows samples again/)).toBeInTheDocument();
    expect(sent).toHaveBeenCalledWith("DELETE", undefined);
    expect(screen.getByRole("button", { name: "Connect Moomoo" })).toBeInTheDocument();
  });
});
