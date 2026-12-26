// SYNTHETIC: every figure on these pages comes from the app's own made-up samples
import FuturesRoute from "@/app/dashboard/futures/page";
import LoansRoute from "@/app/dashboard/loans/page";
import NewsRoute from "@/app/dashboard/news/page";
import OptionsRoute from "@/app/dashboard/options/page";
import PoolsRoute from "@/app/dashboard/liquidity-pools/page";
import PortfolioRoute from "@/app/dashboard/portfolio/page";
import PriceDataRoute from "@/app/dashboard/price-data/page";
import ReplayRoute from "@/app/dashboard/replay/page";
import SettingsRoute from "@/app/dashboard/settings/page";
import SwapRoute from "@/app/dashboard/swap/page";
import TradingRoute from "@/app/dashboard/trading/page";
import VaultsRoute from "@/app/dashboard/vaults/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";

vi.mock("@/server/exchange-rates", () => import("@/test/rates"));

const push = vi.fn();
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ push }),
}));

const show = async (page: ReactNode | Promise<ReactNode>) =>
  renderWithProviders(<MantineProvider>{await page}</MantineProvider>);
const replay = (asked = {}) => ReplayRoute({ searchParams: Promise.resolve(asked) });
const trading = () => TradingRoute({ searchParams: Promise.resolve({}) });
const figure = (label: string) => screen.getAllByText(label)[0].nextElementSibling!.textContent;

const PAGES: [string, () => ReactNode | Promise<ReactNode>][] = [
  ["Trading", trading],
  ["Replay", replay],
  ["Price data", PriceDataRoute],
  ["Options", OptionsRoute],
  ["Futures", FuturesRoute],
  ["News", NewsRoute],
  ["Portfolio", PortfolioRoute],
  ["Loans", LoansRoute],
  ["Vaults", VaultsRoute],
  ["Liquidity pools", PoolsRoute],
  ["Swap", SwapRoute],
];

describe.each(PAGES)("%s", (name, page) => {
  it("says its figures are made up, claims nothing is live, and names every control", async () => {
    await show(page());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(name);
    expect(screen.getByText("Sample data")).toBeInTheDocument();
    expect(screen.getByText(/Every figure here is made up/)).toBeInTheDocument();
    expect(screen.queryByText(/\blive\b/i)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/);
    const roles = ["button", "link", "slider", "combobox", "textbox", "table", "meter"];
    for (const each of roles.flatMap((role) => screen.queryAllByRole(role))) {
      expect(each).toHaveAccessibleName();
    }
  });
});

describe("Trading", () => {
  it("shows the wide gap's result, and warns when there are too few trades", async () => {
    await show(trading());
    const narrow = figure("Profit after costs");
    await userEvent.click(screen.getByRole("radio", { name: "Wide gap" }));
    expect(figure("Profit after costs")).not.toBe(narrow);
    expect(screen.queryByText("Too few trades to judge")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sample rule C" }));
    expect(screen.getByText("Too few trades to judge")).toBeInTheDocument();
  });

  it("links each trade to its day", async () => {
    window.history.replaceState(null, "", "/dashboard/trading?tab=trades");
    await show(trading());
    const [link] = screen.getAllByRole("link", { name: /Replay/ });
    expect(link.getAttribute("href")).toMatch(/replay\?symbol=SPY&day=\d{4}-\d\d-\d\d$/);
  });

  it("keeps the run and the gap you picked on every tab", async () => {
    await show(trading());
    await userEvent.click(screen.getByRole("button", { name: "Sample rule C" }));
    await userEvent.click(screen.getByRole("radio", { name: "Wide gap" }));
    await userEvent.click(screen.getByRole("button", { name: "See every trade" }));
    const table = screen.getByRole("table", { name: "Trades by Sample rule C" });
    expect(table).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Wide gap" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Lost" }));
    for (const cell of table.querySelectorAll("td[data-label=Result]")) {
      expect(cell.textContent).toMatch(/^−/);
    }
    expect(screen.getByText(/How far to trust this one: Too little to judge/)).toBeInTheDocument();
  });

  it("puts two runs side by side, and says when they weren't tested alike", async () => {
    window.history.replaceState(null, "", "/dashboard/trading?tab=compare");
    await show(trading());
    const table = screen.getByRole("table", { name: "Both runs side by side" });
    expect(within(table).getAllByRole("row")).toHaveLength(10);
    expect(screen.getByText(/isn’t always the better rule/)).toBeInTheDocument();
    const first = screen.getByRole("combobox", { name: "First run" });
    const second = screen.getByRole("combobox", { name: "Second run" });
    const [one, other] = [first, second].map((each) => (each as HTMLInputElement).value);
    expect(one).not.toBe(other);
    await userEvent.click(first);
    const choices = screen.getByRole("listbox", { name: "First run", hidden: true });
    await userEvent.click(within(choices).getByRole("option", { name: other, hidden: true }));
    expect(first).toHaveValue(other);
    expect(second).toHaveValue(one);
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/);
  });
});

describe("Replay", () => {
  afterEach(() => vi.useRealTimers());

  it("plays forward, and fills an order only in the next minute", async () => {
    await show(replay());
    vi.useFakeTimers();
    expect(screen.getByText("10:16")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Buy 100" }));
    expect(figure("Shares held")).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(100));
    expect(screen.getByText("10:17")).toBeInTheDocument();
    expect(figure("Shares held")).toBe("100");
  });

  it("undoes orders when you go back before them", async () => {
    await show(replay());
    fireEvent.click(screen.getByRole("button", { name: "Buy 100" }));
    const slider = screen.getByRole("slider", { name: "Time of day" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(figure("Orders filled")).toBe("1");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(figure("Orders filled")).toBe("0");
  });

  it("opens the share and day in the address, and ignores nonsense", async () => {
    const { unmount } = await show(replay({ symbol: "SPY", day: "2025-12-01" }));
    expect(screen.getByRole("heading", { name: "SPY on 1 Dec 2025" })).toBeInTheDocument();
    unmount();
    await show(replay({ symbol: ["x"], day: ["y"] }));
    expect(screen.getByRole("heading", { name: "QQQ on 7 Jan 2026" })).toBeInTheDocument();
  });
});

describe("Futures", () => {
  it("warns when the account can't cover the deposit", async () => {
    await show(FuturesRoute());
    expect(screen.queryByText("Not enough to open this")).not.toBeInTheDocument();
    expect(screen.getByText("Nothing left at")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "E-mini" }));
    expect(screen.getByText("Not enough to open this")).toBeInTheDocument();
    expect(screen.queryByText("Nothing left at")).not.toBeInTheDocument();
  });

  it("follows the index, month and side you pick", async () => {
    await show(FuturesRoute());
    await userEvent.click(screen.getByRole("radio", { name: "S&P 500" }));
    await userEvent.click(screen.getByRole("button", { name: "18 Jun 2026" }));
    await userEvent.click(screen.getByRole("radio", { name: "Sell" }));
    expect(screen.getByRole("heading", { name: "If you sold MESM26 short" })).toBeInTheDocument();
    expect(figure("One point")).toBe("$5.00");
    expect(figure("Broker asks for more money at")).toContain("+");
  });

  it("copes with empty boxes", async () => {
    await show(FuturesRoute());
    await userEvent.clear(screen.getByRole("textbox", { name: "Contracts" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Money in the account" }));
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/);
  });
});

it("warns when a price fall would sell off a loan", async () => {
  await show(LoansRoute());
  expect(screen.getByRole("status")).toHaveTextContent("no loan is sold off");
  fireEvent.keyDown(screen.getByRole("slider"), { key: "Home" });
  expect(screen.getByRole("status")).toHaveTextContent("If coins fall 60%, 2 of 2");
  expect(screen.getAllByText("Would be sold off")).toHaveLength(2);
});

it("offers only coins that a pool can swap, and warns about a big trade", async () => {
  await show(SwapRoute());
  expect(screen.queryByText("A big trade for this pool")).not.toBeInTheDocument();
  const amount = screen.getByRole("textbox", { name: "You pay" });
  await userEvent.clear(amount);
  await userEvent.type(amount, "900");
  expect(screen.getByText("A big trade for this pool")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("combobox", { name: "From" }));
  await userEvent.click(await screen.findByRole("option", { name: "SOL", hidden: true }));
  expect(screen.getByRole("combobox", { name: "To" })).toHaveValue("USDC");
});

it("sorts the portfolio by value", async () => {
  window.history.replaceState(null, "", "/?tab=holdings");
  await show(PortfolioRoute());
  const table = screen.getByRole("table", { name: "Holdings" });
  await userEvent.click(within(table).getByRole("button", { name: "Value in SGD" }));
  const rows = within(table).getAllByRole("row");
  expect(rows[1]).toHaveTextContent("US dollars");
  expect(rows[rows.length - 1]).toHaveTextContent("No price");
});

it("shows only the gaps that tests skip a day for", async () => {
  await show(PriceDataRoute());
  await userEvent.click(screen.getByRole("link", { name: "Gaps" }));
  await userEvent.click(screen.getByRole("radio", { name: "Tests skip" }));
  const rows = within(screen.getByRole("table", { name: "Gaps" }))
    .getAllByRole("row")
    .slice(1);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(row).toHaveTextContent("Skip this day");
});

it("filters the feed by what it's about, and the calendar by topic", async () => {
  await show(NewsRoute());
  await userEvent.click(screen.getByRole("radio", { name: "Companies" }));
  const feed = screen.getByRole("list", { name: "Companies" });
  expect(feed).not.toHaveTextContent("minutes of the last rate meeting");
  expect(feed).toHaveTextContent("a headline from a news site");
  await userEvent.click(screen.getByRole("link", { name: "Calendar" }));
  await userEvent.click(screen.getByRole("radio", { name: "Earnings" }));
  const due = screen.getByRole("table", { name: "Due this month" });
  expect(within(due).getAllByRole("row")).toHaveLength(2);
  expect(due).toHaveTextContent("Sample Company One earnings");
  expect(due).toHaveTextContent("after the US market closes");
});

it("moves the menu from Settings", async () => {
  await show(SettingsRoute({ searchParams: Promise.resolve({}) }));
  await userEvent.click(screen.getByRole("radio", { name: "Bottom" }));
  expect(document.documentElement.dataset.menu).toBe("dock");
  await userEvent.click(screen.getByRole("radio", { name: "Side" }));
});
