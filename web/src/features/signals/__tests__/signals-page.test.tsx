// SYNTHETIC: every price and monitor here is made up
import SignalsRoute from "@/app/dashboard/signals/page";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";
import { resetDemo } from "@/features/demo/lib/demo-books";
import type { Bar } from "@/features/prices/lib/chart-data";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import type { Monitor } from "../lib/monitors";
import { apply, NOTHING, type Order, type Saved, UNREADABLE } from "../lib/saved";

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  usePathname: () => "/dashboard/signals",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
const { account, connection } = vi.hoisted(() => ({
  account: { inUse: "demo" },
  connection: { found: null as { source: string; since: number | null } | null },
}));
vi.mock("@/server/account-in-use", () => ({ accountInUse: async () => account.inUse }));
vi.mock("@/server/site-prices", () => ({ priceConnection: async () => connection.found }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));

const show = (page: ReactNode) => renderWithProviders(<MantineProvider>{page}</MantineProvider>);
const at = (address: string) => window.history.pushState(null, "", address);
const press = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  localStorage.clear();
  account.inUse = "demo";
  connection.found = null;
  at("/dashboard/signals");
});

describe("in the demo", () => {
  it("is marked as made up and shows what needs looking at", async () => {
    show(await SignalsRoute());
    expect(screen.getByText("Sample data")).toBeInTheDocument();
    const now = screen.getByRole("region", { name: "Now" });
    const cards = within(now).getAllByRole("article");
    expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
      "QQQ rises 0.25% within 1 hour",
      "SPY rises above $121.00",
    ]);
    expect(within(cards[1]).getByRole("link", { name: "Open chart" })).toHaveAttribute(
      "href",
      "/dashboard/markets?share=SPY",
    );
    expect(screen.queryByText(/Checking every/)).not.toBeInTheDocument();
  });

  it("adds a monitor after showing how often it would have alerted, and resets", async () => {
    show(await SignalsRoute());
    await press("New monitor");
    await press(/^Level/);
    expect(await screen.findByText(/It would have alerted \d+ times/)).toBeInTheDocument();
    expect(screen.queryByText(/profit|you’d have made/i)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Level"), "the opening range high");
    await press("Save monitor");
    const table = await screen.findByRole("table", { name: "Monitors" });
    expect(within(table).getByText("QQQ crosses above the opening range high")).toBeInTheDocument();
    act(() => void resetDemo());
    expect(
      within(table).queryByText("QQQ crosses above the opening range high"),
    ).not.toBeInTheDocument();
  });

  it("doesn't save a price it can't use", async () => {
    at("/dashboard/signals?monitor=new");
    show(await SignalsRoute());
    await press(/^Price/);
    const price = screen.getByRole("textbox", { name: "Price in US dollars" });
    await userEvent.clear(price);
    await userEvent.type(price, "nothing");
    await press("Save monitor");
    expect(screen.getByRole("alert")).toHaveTextContent("Type a price above zero");
    expect(price).toHaveFocus();
  });

  it("mutes, turns off and removes one", async () => {
    at("/dashboard/signals?tab=monitors");
    show(await SignalsRoute());
    const row = () => screen.getByText("SPY rises above $121.00").closest("tr")!;
    await userEvent.click(within(row()).getByRole("switch"));
    expect(row()).toHaveTextContent("Off");
    await userEvent.click(within(row()).getByRole("button", { name: /^Change/ }));
    await press("Remove");
    await press("Yes, remove it");
    await screen.findByRole("table", { name: "Monitors" });
    expect(screen.queryByText("SPY rises above $121.00")).not.toBeInTheDocument();
  });
});

describe("in Real", () => {
  const NOW = Date.UTC(2026, 0, 8, 15) / 1000;
  const monitor: Monitor = {
    id: crypto.randomUUID(),
    symbol: "QQQ",
    rule: { kind: "price", way: "above", price: 100 },
    warn: false,
    hourly: false,
    on: true,
    mutedUntil: null,
  };
  let saved: Saved;
  let last: number;
  let fails: boolean;
  let unreadable: boolean;
  const orders: Order[] = [];
  const passes = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
  const page = async () => (
    <DashboardShell account={null} connected inUse="real">
      {await SignalsRoute()}
    </DashboardShell>
  );
  const bell = () => screen.getByRole("link", { name: /^Signals, \d|^Signals$/, current: false });

  beforeEach(() => {
    account.inUse = "real";
    connection.found = { source: "made-up", since: 1 };
    saved = { ...NOTHING, monitors: [monitor] };
    last = 99;
    fails = false;
    unreadable = false;
    orders.length = 0;
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW * 1000 });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === "/api/monitors") {
        if (init?.method === "DELETE") {
          unreadable = false;
          saved = NOTHING;
        }
        if (unreadable) return Response.json({ problem: UNREADABLE }, { status: 409 });
        if (init?.method === "POST") {
          const order = JSON.parse(String(init.body)) as Order;
          orders.push(order);
          saved = apply(saved, order, Date.now() / 1000) as Saved;
        }
        return Response.json(saved);
      }
      if (url.startsWith("/api/prices/quotes")) {
        if (fails) return Response.json({ problem: "Made-up failure." }, { status: 503 });
        const quote = { last, lastAt: Math.floor(Date.now() / 1000), bid: null, ask: null };
        return Response.json({ quotes: ["QQQ", "SPY"].map((symbol) => ({ symbol, ...quote })) });
      }
      const bars: Bar[] = [[NOW - 900, 99, 99, 99, 99, 1000]];
      return Response.json({ bars, source: "made-up", asked: true, before: null });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows a banner and counts it on the bell when a limit is passed, and saves it", async () => {
    show(await page());
    await screen.findByText("No monitor is over its limit.");
    await waitFor(() => expect(saved.standings[monitor.id]?.phase).toBe("ok"));
    expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
    last = 101;
    await passes(4);
    const banner = await screen.findByRole("link", { name: /Open Signals to see it/ });
    expect(banner).toHaveTextContent("QQQ rises above $100.00");
    expect(screen.getByRole("link", { name: "Signals, 1 alert now" })).toBeInTheDocument();
    await waitFor(() => expect(saved.events).toHaveLength(1));
    // The price that did it isn't sent or kept
    expect(JSON.stringify(orders)).not.toContain("101");
    last = 102;
    await passes(7);
    expect(saved.events).toHaveLength(1);
    await press("Close this alert");
    expect(screen.queryByText(/Open Signals to see it/)).not.toBeInTheDocument();
    expect(bell()).toHaveAccessibleName("Signals, 1 alert now");
  });

  it("says when it can't check, and carries on by itself", async () => {
    show(await page());
    await screen.findByText("No monitor is over its limit.");
    fails = true;
    await passes(8);
    expect(await screen.findByText("Nothing is being checked right now")).toBeInTheDocument();
    expect(screen.getByText("Can’t check")).toBeInTheDocument();
    fails = false;
    await passes(31);
    await waitFor(() =>
      expect(screen.queryByText("Nothing is being checked right now")).not.toBeInTheDocument(),
    );
  });

  it("offers to start again when they can't be opened, and asks twice", async () => {
    unreadable = true;
    show(await page());
    await passes(2);
    await press("Remove them and start again");
    expect(unreadable).toBe(true);
    await press("Yes, remove them all");
    expect(await screen.findByText("No monitors yet")).toBeInTheDocument();
  });

  it("asks for a connection first", async () => {
    connection.found = { source: "moomoo", since: null };
    show(
      <DashboardShell account={null} inUse="real">
        {await SignalsRoute()}
      </DashboardShell>,
    );
    expect(await screen.findByRole("link", { name: "Connect Moomoo" })).toBeInTheDocument();
    expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  });
});
