// SYNTHETIC: every price and address here is made up
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { LiveOptions } from "@/features/options/components/live-options";
import { ConnectPanel } from "../components/connect-panel";
import { PricesPage } from "../components/prices-page";
import type { Range } from "../lib/chart-data";
import type { Base } from "../lib/candles";
import { sampleCandles, samplePrices } from "../lib/sample-prices";

vi.mock("lightweight-charts", async () => (await import("@/test/chart-library")).library);

const show = (page: ReactNode) => renderWithProviders(<MantineProvider>{page}</MantineProvider>);
let source: string | null;
let quotes: () => Response;
let asked: number;
let symbols: string;
let watchlists: (url: string) => Response;
let options: (url: string) => Response;
const sent = vi.fn<(method: string, body: unknown) => Response>();
let hidden = false;

// 8 January 2026, 10:00 in New York, the day after the stored prices end
const NOW = Date.UTC(2026, 0, 8, 15) / 1000;
const quote = (last: number) =>
  Response.json({
    quotes: [
      { symbol: "QQQ", last, lastAt: NOW, bid: last - 0.01, ask: last + 0.01 },
      { symbol: "SPY", last: 130, lastAt: NOW, bid: null, ask: null },
      { symbol: "AAPL", last: 210, lastAt: NOW, bid: 209.9, ask: 210.1, before: 200 },
    ],
  });

beforeEach(() => {
  source = "moomoo";
  asked = 0;
  hidden = false;
  localStorage.clear();
  watchlists = (url) =>
    Response.json(
      url.includes("name=")
        ? { shares: [{ symbol: "AAPL", name: "Made-up Apple" }], others: 2 }
        : { names: ["Favorites", "All"] },
    );
  quotes = () => quote(123.45);
  sent.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/price-sign-in") {
      return sent(init!.method!, init?.body && JSON.parse(String(init.body)));
    }
    if (url.startsWith("/api/prices/watchlists")) return watchlists(url);
    if (url.startsWith("/api/prices/search")) {
      return Response.json({ shares: [{ symbol: "AAPL", name: "Made-up Apple" }] });
    }
    if (url.startsWith("/api/prices/options")) return options(url);
    if (url.startsWith("/api/prices/quotes")) {
      symbols = new URL(url, "http://localhost").searchParams.get("symbols")!;
      asked++;
      return quotes();
    }
    const query = new URL(url, "http://localhost").searchParams;
    if (url.startsWith("/api/prices/candles")) {
      const found = sampleCandles("QQQ", query.get("size") as Base);
      return Response.json({ ...found, source, asked: source !== null });
    }
    const chart = samplePrices("QQQ", query.get("range") as Range);
    return Response.json({ ...chart, source, asked: source !== null });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const card = () => screen.getByRole("button", { name: /^QQQ/ });
const openTab = async (name: string) => fireEvent.click(await screen.findByRole("link", { name }));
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

  it("shows Bitcoin and Ether only once there are prices for them", async () => {
    show(<PricesPage />);
    await waitFor(() => expect(card()).toHaveTextContent("$123.45"));
    expect(screen.queryByRole("region", { name: "Bitcoin" })).not.toBeInTheDocument();
    const coin = {
      symbol: "BTC-USD",
      last: 90000,
      lastAt: NOW,
      bid: null,
      ask: null,
      before: 80000,
    };
    quotes = () => Response.json({ quotes: [coin] });
    await pass(3.1);
    const shown = await screen.findByRole("region", { name: "Bitcoin" });
    expect(shown).toHaveTextContent("$90,000.00+12.50% since the last close");
    expect(screen.queryByRole("region", { name: "Ether" })).not.toBeInTheDocument();
  });

  it("opens the share a link names", async () => {
    window.history.pushState(null, "", "/dashboard/markets?share=SPY");
    show(<PricesPage />);
    expect(await screen.findByRole("button", { name: /^SPY/, pressed: true })).toBeInTheDocument();
    window.history.pushState(null, "", "/dashboard/markets");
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

describe("shares beyond the two funds", () => {
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });

  it("shows the moomoo watchlist with live prices, and charts the one picked", async () => {
    show(<PricesPage />);
    await openTab("Watchlist");
    const table = await screen.findByRole("table", { name: "Moomoo list" });
    await waitFor(() => expect(table).toHaveTextContent("$210.00"));
    expect(table).toHaveTextContent("+5.00%");
    expect(symbols).toBe("QQQ,SPY,BTC-USD,ETH-USD,AAPL");
    expect(screen.getByRole("combobox", { name: "Which Moomoo list" })).toHaveValue("All");
    expect(screen.getByText(/2 more on this list/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "AAPL" }));
    expect(await screen.findByRole("slider", { name: "AAPL price" })).toBeInTheDocument();
  });

  it("takes the first match with Enter", async () => {
    show(<PricesPage />);
    const search = await screen.findByRole("combobox", { name: /Look up/ });
    await user.type(search, "apple");
    await screen.findByRole("option", { name: /AAPL/, hidden: true });
    await user.type(search, "{Enter}");
    expect(await screen.findByRole("slider", { name: "AAPL price" })).toBeInTheDocument();
  });

  it("keeps a list here when moomoo's can't be read", async () => {
    watchlists = () => Response.json({ problem: "Not allowed." }, { status: 503 });
    show(<PricesPage />);
    await openTab("Watchlist");
    expect(await screen.findByText(/Not allowed\./)).toBeInTheDocument();
    await openTab("My list");
    expect(screen.getByText(/Nothing here yet/)).toBeInTheDocument();
    await openTab("Chart");
    await user.type(screen.getByRole("combobox", { name: /Look up/ }), "apple");
    await user.click(await screen.findByRole("option", { name: /AAPL/, hidden: true }));
    await user.click(screen.getByRole("button", { name: "Add to my list" }));
    await openTab("My list");
    const table = await screen.findByRole("table", { name: "My list" });
    expect(table).toHaveTextContent("Made-up Apple");
    expect(localStorage.getItem("own-watchlist")).toContain("AAPL");
    await openTab("Chart");
    await user.click(screen.getByRole("button", { name: "Remove from my list" }));
    await openTab("My list");
    expect(screen.getByText(/Nothing here yet/)).toBeVisible();
  });

  it("shows a saved share at once on its own tab, apart from moomoo's lists", async () => {
    watchlists = (url) =>
      Response.json(
        url.includes("name=")
          ? { shares: [{ symbol: "MSFT", name: "Made-up Microsoft" }], others: 0 }
          : { names: ["All"] },
      );
    show(<PricesPage />);
    await user.type(await screen.findByRole("combobox", { name: /Look up/ }), "apple");
    await user.click(await screen.findByRole("option", { name: /AAPL/, hidden: true }));
    await user.click(screen.getByRole("button", { name: "Add to my list" }));
    await user.click(screen.getByRole("button", { name: "See my list" }));
    const mine = await screen.findByRole("table", { name: "My list" });
    expect(mine).toBeVisible();
    await waitFor(() => expect(mine).toHaveTextContent(/Made-up Apple.*\$210\.00/));
    expect(mine).not.toHaveTextContent("MSFT");
    await openTab("Watchlist");
    expect(await screen.findByRole("table", { name: "Moomoo list" })).toHaveTextContent("MSFT");
    expect(screen.queryByRole("table", { name: "My list" })).not.toBeInTheDocument();
    // Both lists' prices are asked for, the saved ones first
    await waitFor(() => expect(symbols).toBe("QQQ,SPY,AAPL,BTC-USD,ETH-USD,MSFT"));
  });

  it("still shows a saved share when the browser won't keep it, and says so", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Full", "QuotaExceededError");
    });
    show(<PricesPage />);
    await user.click(await screen.findByRole("button", { name: "Add to my list" }));
    await user.click(screen.getByRole("button", { name: "See my list" }));
    expect(await screen.findByRole("table", { name: "My list" })).toHaveTextContent("QQQ");
    expect(screen.getByRole("alert")).toHaveTextContent("won’t save your list");
  });

  it("pulses only while something has just traded", async () => {
    vi.setSystemTime(NOW * 1000 + 20_000);
    show(<PricesPage />);
    const tag = await screen.findByRole("status");
    await waitFor(() => expect(tag).toHaveTextContent("Live"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveAttribute("data-moving"));
    await pass(180);
    expect(screen.getByRole("status")).toHaveTextContent("Live");
    expect(screen.getByRole("status")).not.toHaveAttribute("data-moving");
  });
});

describe("real options", () => {
  const contract = { id: "a", kind: "call", strike: 100, bid: 2.4, ask: 2.6, volume: 5, open: 9 };
  const chain = (more: object = {}) =>
    Response.json({
      source: "moomoo",
      symbol: "QQQ",
      share: 101,
      at: NOW,
      rate: 0.04,
      expiries: [{ date: "2026-01-16", days: 8 }],
      expiry: {
        date: "2026-01-16",
        days: 8,
        contracts: [
          { ...contract, volatility: 0.2, ...more },
          { ...contract, id: "b", strike: 110, bid: null, ask: null, volatility: null },
        ],
      },
    });

  it("shows bids and asks, and how the nearest would pay", async () => {
    options = () => chain();
    show(<LiveOptions source="moomoo" />);
    const table = await screen.findByRole("table", { name: /QQQ calls/ });
    expect(table).toHaveTextContent("$2.60");
    expect(screen.getByText("If you bought the $100.00 call")).toBeInTheDocument();
    expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
    // Nobody is offering this one
    fireEvent.click(screen.getByRole("button", { name: "$110.00" }));
    expect(screen.getByText(/Nobody is offering the \$110\.00 call/)).toBeInTheDocument();
  });

  it("works out the cost from the live bid and ask", async () => {
    options = () => chain();
    show(<LiveOptions source="moomoo" />);
    const cost = await screen.findByRole("region", { name: /\$100\.00 call costs to trade/ });
    // 2.60 less 2.40, for 100 shares
    expect(cost).toHaveTextContent("Gap between bid and ask$20.00");
    options = () => chain({ bid: null });
    await pass(16);
    expect(cost).toHaveTextContent("Nobody is offering to buy this right now");
  });

  it("asks again, and shows nothing old after two failures", async () => {
    options = () => chain();
    show(<LiveOptions source="moomoo" />);
    await screen.findByRole("table", { name: /QQQ calls/ });
    await openTab("Cost check");
    fireEvent.change(screen.getByRole("textbox", { name: "Strike" }), { target: { value: "95" } });
    await openTab("Chain");
    options = () => chain({ ask: 3.1 });
    await pass(16);
    expect(screen.getByRole("table", { name: /QQQ calls/ })).toHaveTextContent("$3.10");
    options = () => Response.json({ problem: "No option prices." }, { status: 503 });
    await pass(20);
    expect(screen.getByRole("alert")).toHaveTextContent("No option prices.");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    // Typing prices in still works, and keeps what was there
    await openTab("Cost check");
    expect(screen.getByRole("textbox", { name: "Strike" })).toHaveValue("$95");
  });
});

it("asks for no option prices while the cost check is open", async () => {
  const asks = vi.fn();
  options = () => {
    asks();
    return Response.json({ problem: "None." }, { status: 503 });
  };
  window.history.replaceState(null, "", "/dashboard/options?tab=cost");
  show(<LiveOptions source="moomoo" />);
  await pass(40);
  expect(asks).not.toHaveBeenCalled();
});

it("compares and looks back on any share with real prices", async () => {
  show(<PricesPage />);
  await openTab("Watchlist");
  await openTab("Compare");
  fireEvent.click(await screen.findByRole("radio", { name: "AAPL" }));
  expect(await screen.findByRole("slider", { name: "Change in QQQ and AAPL" })).toBeVisible();
  await openTab("History");
  expect(await screen.findByRole("heading", { name: "QQQ gains" })).toBeVisible();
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
    expect(
      await screen.findByText(/Connected\. Markets and Options now show real prices/),
    ).toBeVisible();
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
    expect(await screen.findByText(/show samples again/)).toBeInTheDocument();
    expect(sent).toHaveBeenCalledWith("DELETE", undefined);
    expect(screen.getByRole("button", { name: "Connect Moomoo" })).toBeInTheDocument();
  });
});
