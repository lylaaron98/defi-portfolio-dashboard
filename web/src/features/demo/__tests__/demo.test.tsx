// SYNTHETIC: every holding, price and trade here is made up
import LoansRoute from "@/app/dashboard/loans/page";
import PoolsRoute from "@/app/dashboard/liquidity-pools/page";
import PortfolioRoute from "@/app/dashboard/portfolio/page";
import ReplayRoute from "@/app/dashboard/replay/page";
import SettingsRoute from "@/app/dashboard/settings/page";
import TradingRoute from "@/app/dashboard/trading/page";
import VaultsRoute from "@/app/dashboard/vaults/page";
import { KEY, ownBook } from "@/features/own-figures/lib/figures";
import { WalletForVisitor } from "@/server/own-wallet";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { AccountSwitch } from "../components/account-switch";
import { pickedIn } from "../lib/account";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ push: vi.fn(), refresh }),
}));

vi.mock("@/server/exchange-rates", () => import("@/test/rates"));

const { sitePrices } = vi.hoisted(() => ({ sitePrices: vi.fn() }));
vi.mock("@/server/site-prices", () => ({
  sitePrices,
  priceConnection: async () => ((await sitePrices()) ? { source: "made-up", since: 1 } : null),
}));

const use = (account: string) => void (document.cookie = `account-in-use=${account}`);
const show = async (page: ReactNode | Promise<ReactNode>) =>
  renderWithProviders(<MantineProvider>{await page}</MantineProvider>);
const click = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole("button", { name }));
const none = { searchParams: Promise.resolve({}) };
const figure = (label: string) => screen.getAllByText(label)[0].nextElementSibling!.textContent;
const own = {
  name: "MINE",
  place: "Cash" as const,
  amount: 5,
  currency: "USD" as const,
  price: 1,
  paid: null,
  asOf: "2026-01-05",
  account: "",
  note: "",
};

beforeEach(() => {
  localStorage.clear();
  refresh.mockReset();
  sitePrices.mockReset();
  sitePrices.mockResolvedValue(null);
});
afterEach(() => void (document.cookie = "account-in-use=; max-age=0"));

it("reads only an account that exists", () => {
  expect(pickedIn("a=1; account-in-use=real")).toBe("real");
  expect(pickedIn("account-in-use=admin")).toBeNull();
  expect(pickedIn("not-account-in-use=real")).toBeNull();
  expect(pickedIn(null)).toBeNull();
});

it("changes a demo holding, then resets it, and leaves the real ones as they were", async () => {
  ownBook.add("holdings", [own]);
  const before = localStorage.getItem(KEY);
  use("demo");
  await show(PortfolioRoute());
  const total = figure("Total in Singapore dollars");
  expect(screen.getByText("Sample data")).toBeInTheDocument();
  expect(screen.queryByText("MINE")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reset demo" })).toBeDisabled();

  await userEvent.click(screen.getByRole("link", { name: "Holdings" }));
  await click("Change US dollars");
  const amount = await screen.findByRole("textbox", { name: /^Amount/ });
  await userEvent.clear(amount);
  await userEvent.type(amount, "1");
  await click("Save");
  await waitFor(() => expect(figure("Total in Singapore dollars")).not.toBe(total));
  // Every other holding it started with is still there
  expect(screen.getByRole("button", { name: "Change QQQ" })).toBeInTheDocument();

  await click("Reset demo");
  expect(figure("Total in Singapore dollars")).not.toBe(total);
  await click("Yes, reset the demo");
  expect(figure("Total in Singapore dollars")).toBe(total);
  expect(screen.getByText("The demo is back to its start.")).toBeInTheDocument();
  expect(localStorage.getItem(KEY)).toBe(before);
});

it("adds a simulation beside the demo's runs, and never to the real account", async () => {
  use("demo");
  const { unmount } = await show(TradingRoute(none));
  await click("Add a simulation");
  await userEvent.type(await screen.findByRole("textbox", { name: /^Simulation/ }), "Tried");
  await click("Save");
  const table = await screen.findByRole("table", { name: "Test runs" });
  expect(await within(table).findByRole("button", { name: "Tried" })).toBeInTheDocument();
  expect(within(table).getByRole("button", { name: "Sample rule C" })).toBeInTheDocument();
  expect(localStorage.getItem(KEY)).toBeNull();
  unmount();
  use("real");
  await show(TradingRoute(none));
  expect(screen.getByText("No simulations yet")).toBeInTheDocument();
});

it("keeps closed practice trades in the demo only, and only once", async () => {
  use("demo");
  const { unmount } = await show(ReplayRoute(none));
  const next = () =>
    fireEvent.keyDown(screen.getByRole("slider", { name: "Time of day" }), { key: "ArrowRight" });
  const keep = screen.getByRole("button", { name: "Keep in demo" });
  fireEvent.click(screen.getByRole("button", { name: "Buy 100" }));
  next();
  expect(keep).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Sell 100" }));
  next();
  const result = figure("Result so far");
  fireEvent.click(keep);
  expect(screen.getByText(/^Kept in your practice record/)).toBeInTheDocument();
  expect(keep).toBeDisabled();
  await userEvent.click(screen.getByRole("link", { name: "Practice record" }));
  const record = screen.getByRole("region", { name: "How your practice is going" });
  expect(within(record).getByText("Result so far").nextElementSibling).toHaveTextContent(result!);
  expect(figure("Days practised")).toBe("1");
  expect(screen.getByRole("table", { name: "Days you practised" })).toHaveTextContent(result!);
  unmount();
  window.history.replaceState(null, "", "/dashboard/trading?tab=trades");
  await show(TradingRoute(none));
  // The same trade costs the same on both pages
  expect(await screen.findByRole("table", { name: "Trades by Replay practice" })).toHaveTextContent(
    result!,
  );
  expect(localStorage.getItem(KEY)).toBeNull();
});

it("doesn't offer to keep made-up trades in the real account", async () => {
  use("real");
  await show(ReplayRoute(none));
  expect(screen.queryByRole("button", { name: "Keep in demo" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Practice record" }));
  expect(screen.getByText("Practice is kept in the demo")).toBeInTheDocument();
});

it.each([
  ["Portfolio", PortfolioRoute],
  ["Trading", () => TradingRoute(none)],
  ["Wallet", WalletForVisitor],
  ["Loans", LoansRoute],
])("shows no made-up money on %s in the real account", async (name, page) => {
  use("real");
  await show(page());
  expect(screen.getByRole("heading", { level: 1, name })).toBeInTheDocument();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/\$\d/);
  await click("See it in the demo");
  expect(document.cookie).toContain("account-in-use=demo");
  expect(refresh).toHaveBeenCalled();
});

it.each([
  ["Vaults", VaultsRoute, /^Your deposits$/],
  ["Liquidity pools", PoolsRoute, /^Your .* position$/],
])("shows %s in the real account without the demo's money in them", async (_, page, title) => {
  use("demo");
  const { unmount } = await show(page());
  expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
  unmount();
  use("real");
  await show(page());
  expect(screen.queryByRole("heading", { name: title })).not.toBeInTheDocument();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
});

it("values the demo's shares at genuine prices for someone who may see them", async () => {
  const at = Date.UTC(2028, 0, 5, 20) / 1000;
  const quote = { lastAt: at, bid: null, ask: null, before: 600 };
  sitePrices.mockResolvedValue({
    quotes: async () => [
      { ...quote, symbol: "QQQ", last: 612.34 },
      { ...quote, symbol: "SPY", last: 698.76 },
    ],
  });
  use("demo");
  window.history.replaceState(null, "", "/?tab=holdings");
  await show(PortfolioRoute());
  expect(screen.getByText(/genuine prices from Made-up, 5 Jan 2028/)).toBeInTheDocument();
  expect(screen.getByText("$612.34")).toBeInTheDocument();
  expect(screen.queryByText(/Every figure here is made up/)).not.toBeInTheDocument();
});

it("says so when genuine prices should be there and aren't", async () => {
  sitePrices.mockRejectedValue(new Error("SYNTHETIC"));
  use("demo");
  await show(PortfolioRoute());
  expect(screen.getByText("Genuine share prices can’t be read")).toBeInTheDocument();
  expect(screen.getByText(/Every figure here is made up/)).toBeInTheDocument();
});

it("offers a reset in Settings, and recovers from a damaged demo", async () => {
  localStorage.setItem("demo-holdings", "damaged");
  use("demo");
  const { unmount } = await show(PortfolioRoute());
  expect(screen.getByText("The demo’s figures can’t be read")).toBeInTheDocument();
  unmount();
  await show(SettingsRoute(none));
  await click("Reset demo");
  await click("Yes, reset the demo");
  expect(localStorage.getItem("demo-holdings")).toBeNull();
});

describe("the switch", () => {
  const bar = (account: "demo" | "real") => show(<AccountSwitch account={account} />);

  it("picks the other account and has the page drawn again", async () => {
    await bar("demo");
    expect(screen.getByRole("radio", { name: "Demo" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Real" }));
    expect(document.cookie).toContain("account-in-use=real");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("opens the real account for someone who added figures before there was a demo", async () => {
    ownBook.add("holdings", [own]);
    await bar("demo");
    expect(document.cookie).toContain("account-in-use=real");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stays on the demo when that was picked, and follows another tab", async () => {
    ownBook.add("holdings", [own]);
    use("demo");
    await bar("demo");
    expect(refresh).not.toHaveBeenCalled();
    use("real");
    fireEvent(document, new Event("visibilitychange"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
